import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationTrigger } from '../../common/enums/notification-trigger.enum';
import { NotificationType } from '../../common/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { AppointmentStatus } from '../../common/enums/appointment-status.enum';
import { Appointment } from '../bookings/entities/appointment.entity';
import { Service } from '../clinics/entities/service.entity';
import { User } from '../users/entities/user.entity';
import { PaymentRecord, PaymentType } from '../payments/entities/payment-record.entity';
import { athensDate, athensTime, athensDateTime, personName } from '../notifications/utils/notification-format.util';
import {
  APPOINTMENT_NOTIFY_EVENT,
  AppointmentNotifyPayload,
  PAYMENT_NOTIFY_EVENT,
  PaymentNotifyPayload,
} from './appointment-notify.event';

const WALK_IN_DUMMY_ID = '00000000-0000-0000-0000-000000000000';
const CLINIC_ROLES = [UserRole.CLINIC_OWNER, UserRole.DOCTOR, UserRole.SECRETARIAT] as string[];
const ADMIN_ROLES = [UserRole.ADMIN, UserRole.SUPER_ADMIN] as string[];
const SALES_ROLES = [UserRole.SALESPERSON, UserRole.MANAGER] as string[];

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Μετρητά',
  card: 'Κάρτα',
  pos: 'POS',
  bank_transfer: 'Τραπεζική μεταφορά',
  viva_wallet: 'Κάρτα (online)',
  online_deposit: 'Online προκαταβολή',
  gift_card: 'Δωροκάρτα',
};

function euro(amount: number | string | null | undefined): string {
  const n = Number(amount || 0);
  return `€${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

/**
 * Sends appointment and payment notifications. Recipient rules (one notification per
 * person per event; the person who made the change is never notified about it):
 *  - booked / changed / cancelled: every admin and salesperson once, with client, clinic,
 *    treatments, date, time and who did it.
 *  - client cancels: clinic is told. Clinic cancels: client is told; if it was paid, admins
 *    get a "refund?" alert (only admins decide refunds).
 *  - changed: client gets "Appointment changed"; if the clinic changed, the OLD clinic gets a
 *    plain cancellation (not where the client moved) and the NEW clinic a new appointment.
 *  - no-show: admins and salespeople only, nothing to the client.
 *  - deleted: admins only.
 *  - payments / refunds: admins and the salesperson of that client only.
 */
@Injectable()
export class AppointmentNotificationsListener {
  private readonly logger = new Logger(AppointmentNotificationsListener.name);

  constructor(
    private notificationsService: NotificationsService,
    @InjectRepository(Appointment)
    private appointmentsRepository: Repository<Appointment>,
    @InjectRepository(Service)
    private servicesRepository: Repository<Service>,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(PaymentRecord)
    private paymentsRepository: Repository<PaymentRecord>,
  ) { }

  @OnEvent(APPOINTMENT_NOTIFY_EVENT, { async: true })
  async handleAppointmentNotify(payload: AppointmentNotifyPayload) {
    try {
      await this.dispatch(payload);
    } catch (err: any) {
      // Notifications must never break the booking flow
      this.logger.error(`Appointment notification failed (${payload?.kind} ${payload?.appointmentId}): ${err?.message || err}`);
    }
  }

  @OnEvent(PAYMENT_NOTIFY_EVENT, { async: true })
  async handlePaymentNotify(payload: PaymentNotifyPayload) {
    try {
      await this.dispatchPayment(payload);
    } catch (err: any) {
      this.logger.error(`Payment notification failed (${payload?.paymentId}): ${err?.message || err}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Reminders: two per appointment (about 24h before, and 2h before on the day), each sent
  // exactly once thanks to the persistent dispatch flag. Times are absolute durations, so
  // they are correct in Europe/Athens including DST; texts are formatted in Athens time.
  // ---------------------------------------------------------------------------

  @Cron('*/10 * * * *', { name: 'appointment-reminders' })
  async sendAppointmentReminders() {
    const now = Date.now();
    const HOUR = 60 * 60 * 1000;
    // Windows are wider than the 10 min cron interval so a missed run is caught up.
    await this.sendReminderWindow('reminder_24h', NotificationTrigger.APPOINTMENT_REMINDER, new Date(now + 22 * HOUR), new Date(now + 24 * HOUR + 10 * 60 * 1000));
    await this.sendReminderWindow('reminder_2h', NotificationTrigger.APPOINTMENT_REMINDER_SAME_DAY, new Date(now + 60 * 60 * 1000), new Date(now + 2 * HOUR + 10 * 60 * 1000));
  }

  private async sendReminderWindow(kind: string, trigger: NotificationTrigger, from: Date, to: Date) {
    let appointments: Appointment[] = [];
    try {
      appointments = await this.appointmentsRepository.find({
        where: { startTime: Between(from, to) },
        relations: ['clinic', 'service', 'service.treatment', 'client'],
      });
    } catch (err: any) {
      this.logger.error(`Reminder query failed (${kind}): ${err?.message || err}`);
      return;
    }

    const active = [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED] as string[];
    for (const apt of appointments) {
      if (!active.includes(String(apt.status).toUpperCase())) continue;
      if (!this.hasRealClient(apt)) continue;
      if (this.isNotificationDisabled(apt)) continue;
      // An appointment booked inside the window gets only the reminders still ahead of it:
      // e.g. booked 20h before -> no "tomorrow" reminder, only the 2h one.
      const createdLead = new Date(apt.startTime).getTime() - new Date(apt.createdAt).getTime();
      if (kind === 'reminder_24h' && createdLead < 24 * 60 * 60 * 1000) continue;
      // Only skipped when booked inside the 2 hours themselves (it was 3h, which silently
      // dropped the reminder for anything booked 2-3 hours ahead).
      if (kind === 'reminder_2h' && createdLead < 2 * 60 * 60 * 1000) continue;

      const key = `${kind}:${apt.id}:${new Date(apt.startTime).toISOString()}`;
      if (!(await this.notificationsService.claimDispatch(key, kind, apt.id))) continue;
      try {
        await this.notificationsService.sendTriggeredNotification(trigger, apt.clientId, this.clientContext(apt, await this.treatmentNames(apt)));
      } catch (err: any) {
        this.logger.error(`Reminder ${kind} failed for ${apt.id}: ${err?.message || err}`);
        await this.notificationsService.releaseDispatch(key);
      }
    }
  }

  // ---------------------------------------------------------------------------

  private async loadAppointment(id: string): Promise<Appointment | null> {
    return this.appointmentsRepository.findOne({
      where: { id },
      relations: ['clinic', 'service', 'service.treatment', 'client', 'provider', 'bookedBy', 'representative'],
    });
  }

  private async treatmentNames(apt: Appointment, serviceIdOverride?: string, additionalOverride?: string[]): Promise<string> {
    const ids = [serviceIdOverride ?? apt.serviceId, ...((additionalOverride ?? apt.additionalServiceIds) || [])].filter(Boolean);
    if (ids.length === 0) return 'Θεραπεία';
    const services = await this.servicesRepository.find({ where: { id: In(ids) }, relations: ['treatment'] });
    const byId = new Map(services.map((s) => [s.id, s.treatment?.name]));
    const names = ids.map((id) => byId.get(id)).filter(Boolean);
    return [...new Set(names)].join(' + ') || 'Θεραπεία';
  }

  private clientName(apt: Appointment): string {
    return personName(apt.client, apt.clientDetails?.fullName || 'Πελάτης');
  }

  private async describeActor(actorId?: string): Promise<{ user: User | null; label: string; isClient: boolean; isClinic: boolean; isAdmin: boolean }> {
    if (!actorId) return { user: null, label: 'σύστημα', isClient: false, isClinic: false, isAdmin: false };
    const user = await this.usersRepository.findOne({ where: { id: actorId } });
    const role = String(user?.role || '');
    const name = personName(user, '');
    let roleLabel = '';
    if (ADMIN_ROLES.includes(role)) roleLabel = 'διαχειριστής';
    else if (SALES_ROLES.includes(role)) roleLabel = 'πωλήσεις';
    else if (CLINIC_ROLES.includes(role)) roleLabel = 'κλινική';
    else if (role === UserRole.CLIENT) roleLabel = 'πελάτης';
    const label = name ? (roleLabel ? `${name} (${roleLabel})` : name) : (roleLabel || 'σύστημα');
    return {
      user,
      label,
      isClient: role === UserRole.CLIENT,
      isClinic: CLINIC_ROLES.includes(role),
      isAdmin: ADMIN_ROLES.includes(role),
    };
  }

  private hasRealClient(apt: Appointment): boolean {
    return !!apt.clientId && apt.clientId !== WALK_IN_DUMMY_ID && !!apt.client;
  }

  /**
   * Returns true when automated notifications (emails, push, reminders) must be
   * suppressed for this appointment:
   *  - explicitly disabled on the appointment (`disableNotifications = true`),
   *  - imported from Fresha (notes starting with "Από Fresha" / "Απο Fresha" / "From Fresha"),
   *  - disabled on the client's profile (`client.profile.disableNotifications = true`).
   */
  private isNotificationDisabled(apt: Appointment | null | undefined): boolean {
    if (!apt) return false;
    if ((apt as any).disableNotifications === true) return true;
    const notes = String(apt.notes || '').trim();
    if (/^(απ[όο]|from)\s+fresha\b/i.test(notes)) return true;
    if ((apt.client as any)?.profile?.disableNotifications === true) return true;
    return false;
  }

  private clientContext(apt: Appointment, treatments: string) {
    const addr: any = apt.clinic?.address || {};
    const clinicAddress = [addr.street, addr.city, addr.zipCode].filter(Boolean).join(', ');
    const clinicPhone = apt.clinic?.phone || '';
    const lat = Number(apt.clinic?.latitude);
    const lng = Number(apt.clinic?.longitude);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
    // The clinic's coordinates always point at the right place; a name/address search can
    // land on a different business. Fall back to the address only when there are none.
    const mapQuery = encodeURIComponent(
      hasCoords
        ? `${lat},${lng}`
        : [apt.clinic?.name, addr.street, addr.city, addr.zipCode].filter(Boolean).join(', ') || 'Athens, Greece',
    );
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${mapQuery}`;
    return {
      customerName: apt.client?.firstName || apt.clientDetails?.fullName || '',
      serviceName: treatments,
      appointmentDate: athensDate(apt.startTime),
      appointmentTime: athensTime(apt.startTime),
      clinicName: apt.clinic?.name || '',
      clinicAddress,
      clinicPhone,
      googleMapsUrl,
      clinicMapUrl: googleMapsUrl,
      mapUrl: googleMapsUrl,
      appointmentId: apt.id,
    };
  }

  /** Context for emails to the clinic: the client's full name, not just the first name. */
  private clinicContext(apt: Appointment, treatments: string) {
    return { ...this.clientContext(apt, treatments), customerName: this.clientName(apt) };
  }

  private async notifyClient(apt: Appointment, trigger: NotificationTrigger, treatments: string) {
    if (!this.hasRealClient(apt)) return;
    // "No notifications" on the appointment / customer silences the CUSTOMER only.
    if (this.isNotificationDisabled(apt)) return;
    await this.notificationsService.sendTriggeredNotification(trigger, apt.clientId, this.clientContext(apt, treatments));
  }

  /**
   * Email copy of a clinic notification: to the clinic's own email address and to every
   * owner of the clinic (in-app goes to all clinic staff).
   */
  private async emailClinic(clinicId: string | undefined, trigger: NotificationTrigger, context: any, excludeIds: string[]) {
    if (!clinicId) return;
    try {
      await this.notificationsService.sendClinicEmail(clinicId, trigger, context, excludeIds);
    } catch (err: any) {
      this.logger.error(`Clinic email ${trigger} failed for clinic ${clinicId}: ${err?.message || err}`);
    }
  }

  // ---------------------------------------------------------------------------

  private async dispatch(p: AppointmentNotifyPayload) {
    const apt = await this.loadAppointment(p.appointmentId);
    if (!apt) return;

    // Muted appointments (disableNotifications / Fresha import) never notify the customer (see
    // notifyClient). Staff and the clinic are still told about cancellations and changes; only
    // the creation of a muted appointment (e.g. a bulk import) stays completely silent.
    if (p.kind === 'created' && this.isNotificationDisabled(apt)) {
      this.logger.debug(`Suppressing "created" notifications for appointment ${apt.id} (disableNotifications / Fresha import)`);
      return;
    }

    const actor = await this.describeActor(p.actorId);
    const exclude = p.actorId ? [p.actorId] : [];
    const treatments = await this.treatmentNames(apt);
    const client = this.clientName(apt);
    const clinicName = apt.clinic?.name || 'Κλινική';
    const when = athensDateTime(apt.startTime);
    const data = { appointmentId: apt.id, clinicId: apt.clinicId, type: `appointment_${p.kind}` };

    switch (p.kind) {
      case 'created': {
        // Booked by the client (app / website), not by staff: admins must act on it.
        const selfBooked = !apt.bookedById || apt.bookedById === apt.clientId || actor.isClient;
        const isPending = String(apt.status).toUpperCase() !== AppointmentStatus.CONFIRMED;
        const phone = apt.client?.phone || apt.clientDetails?.phone || '';
        const dateStr = athensDate(apt.startTime);
        const timeStr = athensTime(apt.startTime);
        // In-app (bell) + mobile push; clicking opens this appointment in the calendar.
        const staffData = { ...data, link: `/crm/calendar?appointmentId=${apt.id}` };
        const details = [
          client,
          `Τηλ: ${phone || '-'}`,
          `Θεραπεία: ${treatments}`,
          `Κλινική: ${clinicName}`,
          `Ημ/νία: ${dateStr}`,
          `Ώρα: ${timeStr}`,
        ].join(' · ');
        if (selfBooked) {
          // Client bookings go ONLY to the admins (push + bell + email), never to salespeople.
          await this.notificationsService.notifyAdmins(
            'Νέο ραντεβού από πελάτη',
            `${details}${isPending ? ' · Αναμένει επιβεβαίωση' : ''}`,
            staffData,
            exclude,
          );
        } else {
          await this.notificationsService.notifyAllStaff(
            'Νέο ραντεβού',
            `${details} · Καταχώρηση: ${actor.label}`,
            staffData,
            exclude,
          );
        }
        if (selfBooked) {
          try {
            await this.notificationsService.sendAdminNewBookingEmail({
              appointmentId: apt.id,
              clientName: client,
              clientPhone: phone,
              treatment: treatments,
              clinicName,
              date: dateStr,
              time: timeStr,
              pending: isPending,
            });
          } catch (err: any) {
            this.logger.error(`New booking email failed for ${apt.id}: ${err?.message || err}`);
          }
        }
        if (apt.clinicId) {
          await this.notificationsService.notifyClinicStaff(
            apt.clinicId,
            'Νέο ραντεβού',
            `${client} · ${treatments} · ${when}`,
            data,
            [],
            exclude,
          );
          await this.emailClinic(apt.clinicId, NotificationTrigger.CLINIC_NEW_APPOINTMENT, this.clinicContext(apt, treatments), exclude);
        }
        const confirmed = String(apt.status).toUpperCase() === AppointmentStatus.CONFIRMED;
        await this.notifyClient(apt, confirmed ? NotificationTrigger.APPOINTMENT_CONFIRMED : NotificationTrigger.APPOINTMENT_BOOKED, treatments);
        break;
      }

      case 'changed': {
        const prev = p.previous || {};
        const oldStart = prev.startTime ? new Date(prev.startTime) : null;
        // Date or start time, to the minute. A different duration (end time) is not a change of time.
        const minuteOf = (d: Date) => Math.floor(new Date(d).getTime() / 60000);
        const timeChanged = !!oldStart && minuteOf(oldStart) !== minuteOf(apt.startTime);
        const clinicChanged = !!prev.clinicId && prev.clinicId !== apt.clinicId;
        const treatmentChanged =
          (prev.serviceId !== undefined && prev.serviceId !== apt.serviceId) ||
          (prev.additionalServiceIds !== undefined &&
            JSON.stringify([...(prev.additionalServiceIds || [])].sort()) !== JSON.stringify([...(apt.additionalServiceIds || [])].sort()));
        const providerChanged = prev.providerId !== undefined && prev.providerId !== apt.providerId;
        const ownerChanged =
          (prev.bookedById !== undefined && prev.bookedById !== apt.bookedById) ||
          (prev.representativeId !== undefined && prev.representativeId !== apt.representativeId);

        if (!timeChanged && !clinicChanged && !treatmentChanged && !providerChanged && !ownerChanged) return;

        const oldClinicName = clinicChanged
          ? (await this.appointmentsRepository.manager.query('SELECT name FROM clinics WHERE id = $1', [prev.clinicId]))?.[0]?.name || 'προηγούμενη κλινική'
          : clinicName;
        const before = oldStart ? athensDateTime(oldStart) : when;
        const changes: string[] = [];
        if (timeChanged) changes.push(`ώρα: ${before} → ${when}`);
        if (clinicChanged) changes.push(`κλινική: ${oldClinicName} → ${clinicName}`);
        if (treatmentChanged) changes.push(`θεραπεία: ${treatments}`);
        if (providerChanged) changes.push(`γιατρός: ${personName(apt.provider, '-')}`);
        if (ownerChanged) changes.push(`υπεύθυνος: ${personName(apt.representative || apt.bookedBy, '-')}`);
        const pendingNote = p.isClientReschedule ? ' · Αναμένει επιβεβαίωση' : '';

        const changePhone = apt.client?.phone || apt.clientDetails?.phone || '-';
        await this.notificationsService.notifyAllStaff(
          p.isClientReschedule ? 'Αλλαγή ραντεβού από πελάτη' : 'Αλλαγή ραντεβού',
          `${client} · Τηλ: ${changePhone} · ${treatments} · ${clinicName} · ${when} · ${changes.join(', ')} · Αλλαγή από: ${actor.label}${pendingNote}`,
          { ...data, link: `/crm/calendar?appointmentId=${apt.id}` },
          exclude,
        );

        // Client: only when the date / start time changes (or the visit moves to another clinic).
        // Editing the duration, the treatment, the doctor, the price or the notes sends the client nothing.
        if ((timeChanged || clinicChanged) && apt.clientId !== p.actorId) {
          await this.notifyClient(apt, NotificationTrigger.APPOINTMENT_RESCHEDULED, treatments);
        }

        if (clinicChanged) {
          // Old clinic: plain cancellation, without learning where the client moved
          const oldDate = oldStart || apt.startTime;
          await this.notificationsService.notifyClinicStaff(
            prev.clinicId,
            'Ακύρωση ραντεβού',
            `Το ραντεβού ${athensDate(oldDate)} ${athensTime(oldDate)} (${client}) ακυρώθηκε.`,
            { appointmentId: apt.id, clinicId: prev.clinicId, type: 'appointment_cancelled' },
            [],
            exclude,
          );
          await this.emailClinic(prev.clinicId, NotificationTrigger.CLINIC_APPOINTMENT_CANCELLED, {
            appointmentDate: athensDate(oldDate),
            appointmentTime: athensTime(oldDate),
            clinicName: oldClinicName,
            customerName: client,
            serviceName: treatments,
            cancelledBy: 'BeautyDoctors',
          }, exclude);

          // New clinic: a new appointment
          await this.notificationsService.notifyClinicStaff(apt.clinicId, 'Νέο ραντεβού', `${client} · ${treatments} · ${when}`, data, [], exclude);
          await this.emailClinic(apt.clinicId, NotificationTrigger.CLINIC_NEW_APPOINTMENT, this.clinicContext(apt, treatments), exclude);
        } else if (timeChanged || treatmentChanged || providerChanged) {
          await this.notificationsService.notifyClinicStaff(
            apt.clinicId,
            'Αλλαγή ραντεβού',
            `${client} · ${treatments} · ${changes.filter((c) => !c.startsWith('υπεύθυνος')).join(', ')}${pendingNote}`,
            data,
            [],
            exclude,
          );
        }
        break;
      }

      case 'cancelled': {
        const paid = Number(p.paidAmount || 0);
        const cancelPhone = apt.client?.phone || apt.clientDetails?.phone || '-';
        await this.notificationsService.notifyAllStaff(
          actor.isClient ? 'Ακύρωση ραντεβού από πελάτη' : 'Ακύρωση ραντεβού',
          `${client} · Τηλ: ${cancelPhone} · ${treatments} · ${clinicName} · ${when} · Ακύρωση από: ${actor.label}${paid > 0 ? ` · Πληρωμένο ${euro(paid)}` : ''}`,
          { ...data, link: `/crm/calendar?appointmentId=${apt.id}` },
          exclude,
        );

        // Client cancels -> clinic is told; staff/clinic cancels -> client is told.
        if (!actor.isClinic && apt.clinicId) {
          await this.notificationsService.notifyClinicStaff(
            apt.clinicId,
            'Ακύρωση ραντεβού',
            `Το ραντεβού ${when} (${client}) ακυρώθηκε.`,
            data,
            [],
            exclude,
          );
          await this.emailClinic(apt.clinicId, NotificationTrigger.CLINIC_APPOINTMENT_CANCELLED, { ...this.clinicContext(apt, treatments), cancelledBy: actor.label }, exclude);
        }
        // Always send cancellation confirmation email/notification to the client (even when the client cancels their own appointment)
        await this.notifyClient(apt, NotificationTrigger.APPOINTMENT_CANCELED, treatments);

        // Paid appointment cancelled by anyone but an admin: admins decide about the refund.
        if (paid > 0 && !actor.isAdmin) {
          const title = 'Ακύρωση πληρωμένου ραντεβού: επιστροφή χρημάτων;';
          const message = `${client} · ${treatments} · ${clinicName} · ${when} · Πληρωμένο ${euro(paid)} · Ακύρωση από: ${actor.label}. Αποφασίστε αν θα γίνει επιστροφή.`;
          const adminIds = await this.notificationsService.getAdminIds();
          await this.notificationsService.notifyUsers(adminIds, title, message, { ...data, type: 'refund_decision', paidAmount: paid });
          for (const adminId of adminIds) {
            await this.notificationsService.sendTriggeredNotification(
              NotificationTrigger.ADMIN_ALERT,
              adminId,
              { title, message },
              { channels: [NotificationType.EMAIL] },
            );
          }
        }
        break;
      }

      case 'confirmed': {
        if (apt.clientId !== p.actorId) {
          await this.notifyClient(apt, NotificationTrigger.APPOINTMENT_CONFIRMED, treatments);
        }
        break;
      }

      case 'no_show': {
        await this.notificationsService.notifyAllStaff(
          'Μη εμφάνιση πελάτη',
          `${client} · ${treatments} · ${clinicName} · ${when} · Καταχώρηση από: ${actor.label}`,
          data,
          exclude,
        );
        break;
      }

      case 'completed': {
        // One review request per appointment, right after the visit.
        if (this.hasRealClient(apt) && !this.isNotificationDisabled(apt) && (await this.notificationsService.claimDispatch(`review_request:${apt.id}`, 'review_request', apt.id))) {
          const base = (process.env.APP_FRONTEND_URL || process.env.FRONTEND_URL || 'https://beautydoctors.gr').replace(/\/$/, '');
          await this.notificationsService.sendTriggeredNotification(NotificationTrigger.REVIEW_REQUEST, apt.clientId, {
            ...this.clientContext(apt, treatments),
            reviewUrl: `${base}/reviews`,
          });
        }
        break;
      }

      case 'deleted': {
        await this.notificationsService.notifyAdmins(
          'Διαγραφή ραντεβού',
          `${client} · ${treatments} · ${clinicName} · ${when} · Διαγραφή από: ${actor.label}`,
          data,
          exclude,
        );
        break;
      }
    }
  }

  private async dispatchPayment(p: PaymentNotifyPayload) {
    const payment = await this.paymentsRepository.findOne({ where: { id: p.paymentId } });
    if (!payment) return;

    const actorId = p.actorId || payment.recordedById;
    const exclude = actorId ? [actorId] : [];
    const apt = payment.appointmentId ? await this.loadAppointment(payment.appointmentId) : null;
    const clientUser = apt?.client || (payment.clientId ? await this.usersRepository.findOne({ where: { id: payment.clientId } }) : null);
    const client = apt ? this.clientName(apt) : personName(clientUser, 'Πελάτης');
    const clinicName = apt?.clinic?.name || '';
    const method = PAYMENT_METHOD_LABELS[payment.method] || payment.method || '';

    // Only admins and the salesperson of this client/appointment: never other salespeople.
    const salesCandidates = [payment.salespersonId, apt?.representativeId, apt?.bookedById].filter(Boolean);
    const salesUsers = salesCandidates.length
      ? await this.usersRepository.find({ where: { id: In(salesCandidates) } })
      : [];
    const salesIds = salesUsers.filter((u) => SALES_ROLES.includes(String(u.role))).map((u) => u.id);
    const recipients = [...(await this.notificationsService.getAdminIds()), ...salesIds];
    const data = { paymentId: payment.id, appointmentId: payment.appointmentId, type: `payment_${payment.type}` };
    const where = [client, clinicName, apt ? athensDateTime(apt.startTime) : ''].filter(Boolean).join(' · ');

    if (payment.type === PaymentType.PAYMENT || payment.type === PaymentType.DEPOSIT) {
      await this.notificationsService.notifyUsers(
        recipients,
        payment.type === PaymentType.DEPOSIT ? 'Προκαταβολή' : 'Νέα πληρωμή',
        `${euro(payment.amount)} (${method}) · ${where}`,
        data,
        exclude,
      );
      if (apt?.clinicId) {
        await this.notificationsService.notifyClinicStaff(apt.clinicId, 'Νέα πληρωμή', `${euro(payment.amount)} (${method}) · ${client} · ${athensDateTime(apt.startTime)}`, data, [], exclude);
      }
      if (clientUser && clientUser.role === UserRole.CLIENT && !this.isNotificationDisabled(apt)) {
        await this.notificationsService.sendTriggeredNotification(
          NotificationTrigger.PAYMENT_RECEIPT,
          clientUser.id,
          {
            ...(apt ? this.clientContext(apt, await this.treatmentNames(apt)) : { customerName: clientUser.firstName }),
            amount: euro(payment.amount),
            paymentMethod: method,
          },
          { channels: [NotificationType.EMAIL] },
        );
      }
    } else if (payment.type === PaymentType.REFUND) {
      // Automatic "refund" ledger rows written on cancel are bookkeeping only: the cancel
      // notification already covers them (and admins decide the real refund).
      if (String(payment.notes || '').startsWith('Auto-refund record')) return;
      await this.notificationsService.notifyUsers(recipients, 'Επιστροφή χρημάτων', `${euro(payment.amount)} · ${where}`, data, exclude);
      if (clientUser && clientUser.role === UserRole.CLIENT && !this.isNotificationDisabled(apt)) {
        await this.notificationsService.sendTriggeredNotification(
          NotificationTrigger.REFUND_ISSUED,
          clientUser.id,
          {
            ...(apt ? this.clientContext(apt, await this.treatmentNames(apt)) : { customerName: clientUser.firstName }),
            amount: euro(payment.amount),
          },
          { channels: [NotificationType.EMAIL] },
        );
      }
    } else if (payment.type === PaymentType.VOID) {
      await this.notificationsService.notifyUsers(recipients, 'Ακύρωση πληρωμής', `${euro(payment.amount)} · ${where}`, data, exclude);
    }
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, In } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CustomerRecord } from './entities/customer-record.entity';
import { User } from '../users/entities/user.entity';
import { Appointment } from '../bookings/entities/appointment.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../../common/enums/notification-type.enum';
import { NotificationTrigger } from '../../common/enums/notification-trigger.enum';
import { athensDateTime } from '../notifications/utils/notification-format.util';
import { AppointmentStatus } from '../../common/enums/appointment-status.enum';
import { CrmAction } from './entities/crm-action.entity';
import { UserRole } from '../../common/enums/user-role.enum';
import {
  BUSINESS_TIMEZONE,
  confirmationCallDueDate,
  automaticTaskDueDate,
  formatDateTimeInTz,
} from '../../common/utils/timezone.util';

export interface TaskAutomationRule {
  id: string;
  name: string;
  trigger: 'appointment_scheduled';
  actionType: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  template: string;
}

/** Marker stored in metadata.automationRule of the one automatic task per booking. */
export const CONFIRMATION_RULE_ID = 'appointment_confirmation';
/** Marker of the task created when the customer cancels / reschedules through the app. */
export const CLIENT_CHANGE_RULE_ID = 'client_appointment_change';
/** Marker of the "new online booking - confirm it" task of an appointment the customer booked. */
export const ONLINE_BOOKING_RULE_ID = 'online_booking_new';
/** Bookings older than this get no "new online booking" task (nothing is created for old ones). */
const ONLINE_BOOKING_TASK_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Roles that may own CRM tasks (BeautyDoctors staff). Doctors/clinic/clients never do. */
export { TASK_OWNER_ROLES } from './task-owner-roles';
import { TASK_OWNER_ROLES } from './task-owner-roles';

const ACTIVE_STATUSES: string[] = [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED];
const DONE_STATUSES: string[] = [AppointmentStatus.COMPLETED, AppointmentStatus.EXECUTED];
const CLOSED_STATUSES: string[] = [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW, AppointmentStatus.DELETED];
const OPEN_TASK_STATUSES = ['pending', 'in_progress'];
const WALK_IN_DUMMY_ID = '00000000-0000-0000-0000-000000000000';
/** Version of the due-date rule stored on each task: open tasks made under an older rule are moved once. */
const CONFIRMATION_LEAD_RULE = '1wd';

/**
 * CRM task automation.
 *
 * Business rule: exactly ONE automatic task per booking, the confirmation call,
 * due on the previous working day (Mon-Fri; Friday for Monday visits) at 08:00 Europe/Athens.
 * A booking the CUSTOMER made online also gets a "new online booking - confirm it" task at once.
 * Appointments entered with a past date get no confirmation task.
 * It follows the appointment: reschedule moves it, cancel/no-show cancels it,
 * completion completes it. The only other automatic task: when the CUSTOMER cancels or
 * reschedules through the app, the person responsible and the Super Admin get a call task
 * (see createClientChangeTasks). No follow-up, no-show, treatment or no-contact reminders.
 */
@Injectable()
export class TaskAutomationService {
  private readonly logger = new Logger(TaskAutomationService.name);
  private readonly syncLocks = new Map<string, Promise<void>>();

  constructor(
    @InjectRepository(CrmAction)
    private crmActionsRepository: Repository<CrmAction>,
    @InjectRepository(CustomerRecord)
    private customerRecordsRepository: Repository<CustomerRecord>,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(Appointment)
    private appointmentsRepository: Repository<Appointment>,
    private eventEmitter: EventEmitter2,
    private notificationsService: NotificationsService,
  ) { }

  private readonly rules: TaskAutomationRule[] = [
    {
      id: CONFIRMATION_RULE_ID,
      name: 'Appointment confirmation call (previous working day, 08:00 Athens)',
      trigger: 'appointment_scheduled',
      actionType: 'confirmation_call_reminder',
      priority: 'high',
      template: 'Κλήση επιβεβαίωσης: {client} - {treatment}',
    },
  ];

  async getAutomationRules(): Promise<TaskAutomationRule[]> {
    return this.rules;
  }

  /** First active admin (then super admin): owner for online client bookings. */
  private async findDefaultAdminId(): Promise<string | null> {
    for (const role of [UserRole.ADMIN, UserRole.SUPER_ADMIN]) {
      const admin = await this.usersRepository.findOne({
        where: { role, isActive: true },
        order: { createdAt: 'ASC' } as any,
      });
      if (admin) return admin.id;
    }
    return null;
  }

  /**
   * A booking made by the client (app / website) or by the system: nobody from staff
   * created it. Staff hear about it through the "new online booking" task.
   */
  private async isSelfBooking(appointment: Appointment): Promise<boolean> {
    if (!appointment.bookedById || appointment.bookedById === appointment.clientId) return true;
    const booker = appointment.bookedBy?.role
      ? appointment.bookedBy
      : await this.usersRepository.findOne({ where: { id: appointment.bookedById } });
    return !booker || String(booker.role || '').toLowerCase() === UserRole.CLIENT;
  }

  /**
   * Owner of the confirmation task, in order:
   *  1. the person responsible for the appointment (representative), when BD staff;
   *  2. the salesperson the customer is assigned to (CRM record);
   *  3. whoever booked it, when BD staff;
   *  4. an admin. Never a doctor, clinic or secretary account.
   * So a booking by the clinic secretary goes to the customer's salesperson, not to an admin.
   */
  private async resolveOwnerId(appointment: Appointment): Promise<string | null> {
    const staffId = async (userId?: string | null): Promise<string | null> => {
      if (!userId) return null;
      const user = await this.usersRepository.findOne({ where: { id: userId } });
      return user && TASK_OWNER_ROLES.includes(user.role) && user.isActive !== false ? user.id : null;
    };

    const representative = await staffId(appointment.representativeId);
    if (representative) return representative;

    if (appointment.clientId) {
      const record = await this.customerRecordsRepository.findOne({ where: { customerId: appointment.clientId } });
      const assigned = await staffId(record?.assignedSalespersonId);
      if (assigned) return assigned;
    }

    const booker = await staffId(appointment.bookedById);
    if (booker) return booker;

    return this.findDefaultAdminId();
  }

  private async notifyTaskAssigned(ownerId: string, taskId: string, title: string, dueDate?: Date | null): Promise<void> {
    try {
      const due = dueDate ? ` · Λήξη ${athensDateTime(dueDate)}` : '';
      await this.notificationsService.create(
        ownerId,
        NotificationType.PUSH,
        'Σας ανατέθηκε εργασία',
        `Σας ανατέθηκε η εργασία: ${title}${due}`,
        { actionId: taskId, trigger: 'TASK_OPEN' },
      );
    } catch (e: any) {
      this.logger.warn(`Failed to notify task owner ${ownerId}: ${e?.message || e}`);
    }
  }

  private async isBdStaff(userId?: string | null): Promise<boolean> {
    if (!userId) return false;
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    return !!user && TASK_OWNER_ROLES.includes(user.role);
  }

  /** Open confirmation-type tasks of an appointment, incl. legacy shapes created by older code. */
  private async findConfirmationTasks(appointmentId: string): Promise<CrmAction[]> {
    return this.crmActionsRepository
      .createQueryBuilder('action')
      .where(
        `(
          (action.relatedAppointmentId = :aid AND action.actionType IN ('confirmation_call_reminder', 'appointment'))
          OR (action.metadata->>'appointmentId' = :aidText AND action.metadata->>'workflow' = 'call_center_confirmation')
        )`,
        { aid: appointmentId, aidText: String(appointmentId) },
      )
      .orderBy(`CASE WHEN action.metadata->>'automationRule' = '${CONFIRMATION_RULE_ID}' THEN 0 WHEN action.actionType = 'confirmation_call_reminder' THEN 1 ELSE 2 END`, 'ASC')
      .addOrderBy('action.createdAt', 'ASC')
      .getMany();
  }

  /**
   * Brings the confirmation task of one appointment in line with the appointment:
   * create (once), move on reschedule, close on cancel/no-show/complete.
   * Safe to call any number of times (idempotent).
   */
  async syncConfirmationTask(
    appointmentOrId: string | { id?: string } | null | undefined,
    opts: { justConfirmed?: boolean } = {},
  ): Promise<void> {
    const appointmentId = typeof appointmentOrId === 'string' ? appointmentOrId : appointmentOrId?.id;
    if (!appointmentId) return;

    // Event handlers and the hourly reconcile can sync the same appointment at once: run them one after
    // the other so both don't see "no task yet" and create two
    const previous = this.syncLocks.get(appointmentId) ?? Promise.resolve();
    const current = previous.then(() => this.doSyncConfirmationTask(appointmentId, opts));
    this.syncLocks.set(appointmentId, current);
    try {
      await current;
    } finally {
      if (this.syncLocks.get(appointmentId) === current) this.syncLocks.delete(appointmentId);
    }
  }

  private async doSyncConfirmationTask(appointmentId: string, opts: { justConfirmed?: boolean } = {}): Promise<void> {
    try {
      const appointment = await this.appointmentsRepository.findOne({
        where: { id: appointmentId },
        relations: ['client', 'clinic', 'service', 'service.treatment', 'bookedBy'],
      });
      const tasks = await this.findConfirmationTasks(appointmentId);
      const openTasks = tasks.filter(t => OPEN_TASK_STATUSES.includes(t.status));

      // Appointment gone, cancelled, no-show or done -> close the open task(s)
      const status = String(appointment?.status || '').toUpperCase();
      if (!appointment || CLOSED_STATUSES.includes(status) || DONE_STATUSES.includes(status)) {
        const done = !!appointment && DONE_STATUSES.includes(status);
        await this.closeOnlineBookingTasks(appointmentId, done ? 'completed' : 'cancelled', `appointment_${status.toLowerCase() || 'deleted'}`);
        for (const task of openTasks) {
          await this.crmActionsRepository.update(task.id, {
            status: done ? 'completed' : 'cancelled',
            completedAt: done ? new Date() : task.completedAt,
            metadata: { ...(task.metadata || {}), closedBy: 'system', closedReason: `appointment_${status.toLowerCase() || 'deleted'}` },
          } as any);
        }
        return;
      }

      if (!ACTIVE_STATUSES.includes(status)) return; // e.g. PENDING_PAYMENT, ARRIVED, IN_PROGRESS: leave as is
      if (!appointment.clientId || appointment.clientId === WALK_IN_DUMMY_ID) return;

      // "Confirmed" on an appointment means it is BOOKED, not that the customer was called.
      // The confirmation-call task therefore stays open whatever the appointment status is and
      // is closed only by the salesperson, or when the appointment is cancelled / finished.
      // (opts.justConfirmed is accepted for the callers but no longer closes anything.)
      void opts;

      const startIso = new Date(appointment.startTime).toISOString();
      const now = new Date();
      const appointmentInPast = new Date(appointment.startTime).getTime() <= now.getTime();
      const regularDueDate = confirmationCallDueDate(new Date(appointment.startTime));
      let dueDate = regularDueDate;
      if (dueDate < now) dueDate = now; // booked less than 1 day ahead: call now

      // Booked by the customer (app / website): the salesperson gets a "new online booking -
      // confirm it" task at once, and then the normal confirmation call one working day before.
      // Booked inside that last working day: the first task already is the call, no second one.
      const selfBooked = await this.isSelfBooking(appointment);
      if (selfBooked) {
        await this.ensureOnlineBookingTask(appointment);
        const bookedAt = appointment.createdAt ? new Date(appointment.createdAt) : now;
        if (tasks.length === 0 && regularDueDate.getTime() <= bookedAt.getTime()) return;
      }

      const [primary, ...duplicates] = tasks;

      // Older code created 2-4 tasks per booking: keep one, cancel the other open ones
      for (const dup of duplicates.filter(t => OPEN_TASK_STATUSES.includes(t.status))) {
        await this.crmActionsRepository.update(dup.id, {
          status: 'cancelled',
          metadata: { ...(dup.metadata || {}), closedBy: 'system', closedReason: 'duplicate_automatic_task' },
        } as any);
      }

      if (primary) {
        const sameStart = primary.metadata?.appointmentStart === startIso;
        const isOpen = OPEN_TASK_STATUSES.includes(primary.status);
        const ownerIsStaff = await this.isBdStaff(primary.salespersonId);
        const needsOneDayMigration =
          sameStart &&
          isOpen &&
          primary.metadata?.leadRule !== CONFIRMATION_LEAD_RULE &&
          (primary.metadata?.createdBy === 'system' || primary.metadata?.automationRule === CONFIRMATION_RULE_ID) &&
          new Date(appointment.startTime) > now;
        const updates: Partial<CrmAction> = {};
        // Closed by the old rule "appointment confirmed => task done" although nobody called the
        // customer: reopened while the call can still be made (the appointment has not started).
        const wronglyAutoClosed =
          !isOpen &&
          primary.metadata?.closedBy === 'system' &&
          ['appointment_confirmed', 'client_self_booking'].includes(primary.metadata?.closedReason) &&
          !(Array.isArray(primary.metadata?.callNotes) && primary.metadata.callNotes.length) &&
          new Date(appointment.startTime) > now;

        // Legacy task without a known appointment time that is already closed: leave history alone
        if ((!sameStart && (isOpen || primary.metadata?.appointmentStart)) || needsOneDayMigration || wronglyAutoClosed) {
          // Legacy task shape, appointment moved, or migrating open task from old 2-day to 1-day lead rule
          updates.dueDate = dueDate;
          updates.reminderDate = dueDate;
          if (primary.actionType !== 'confirmation_call_reminder') {
            updates.actionType = 'confirmation_call_reminder';
            updates.title = primary.title?.replace(/^(Appointment|Confirmation Call Reminder)\b/i, 'Κλήση επιβεβαίωσης') || 'Κλήση επιβεβαίωσης';
          } else if (/^Confirmation call\b/i.test(primary.title || '')) {
            updates.title = primary.title.replace(/^Confirmation call\b/i, 'Κλήση επιβεβαίωσης');
          }
          updates.relatedAppointmentId = appointment.id;
          // The task text names the appointment day and time: keep it in step with the appointment.
          updates.description = `Καλέστε τον πελάτη για επιβεβαίωση του ραντεβού στις ${formatDateTimeInTz(appointment.startTime, BUSINESS_TIMEZONE)} στο ${appointment.clinic?.name || 'ιατρείο'}.`;
          if (appointment.clinic?.name) updates.clinic = appointment.clinic.name;
          if (!isOpen) {
            updates.status = 'pending';
            updates.completedAt = null;
          }
          const { reminderSent: _sent, closedBy: _closedBy, closedReason: _closedReason, ...rest } = primary.metadata || {};
          updates.metadata = {
            ...rest,
            automationRule: CONFIRMATION_RULE_ID,
            appointmentId: appointment.id,
            appointmentStart: startIso,
            leadRule: CONFIRMATION_LEAD_RULE,
            workflow: 'call_center_confirmation',
            createdBy: primary.metadata?.createdBy || 'system',
          };
        }
        // The task follows the person responsible for the appointment: when that changes (or the
        // task sits with a non-staff account) the open automatic task moves to the new owner.
        // A task someone reassigned by hand (metadata.manualOwner) stays where it was put.
        const isAutomatic = primary.metadata?.createdBy === 'system' || primary.metadata?.automationRule === CONFIRMATION_RULE_ID;
        const mayFollowOwner = isAutomatic && !primary.metadata?.manualOwner;
        let reassignedTo: string | null = null;
        if ((isOpen || updates.status === 'pending') && (!ownerIsStaff || mayFollowOwner)) {
          const ownerId = await this.resolveOwnerId(appointment);
          if (ownerId && ownerId !== primary.salespersonId) {
            updates.salespersonId = ownerId;
            reassignedTo = ownerId;
          }
        }
        // Remember the status seen now, to notice a later PENDING -> CONFIRMED
        const stillOpen = updates.status ? updates.status === 'pending' : isOpen;
        if (stillOpen && primary.metadata?.appointmentStatus !== status) {
          updates.metadata = { ...(updates.metadata || primary.metadata || {}), appointmentStatus: status };
        }
        if (Object.keys(updates).length) {
          await this.crmActionsRepository.update(primary.id, updates as any);
        }
        if (reassignedTo) {
          await this.notifyTaskAssigned(reassignedTo, primary.id, updates.title || primary.title, updates.dueDate || primary.dueDate);
        }
        return;
      }

      // An appointment entered with a past date (a visit recorded afterwards): nobody is called.
      if (appointmentInPast) return;

      // No task yet: create it
      const ownerId = await this.resolveOwnerId(appointment);
      if (!ownerId) {
        this.logger.warn(`No admin found to own the confirmation task of appointment ${appointment.id}`);
        return;
      }

      let record = await this.customerRecordsRepository.findOne({ where: { customerId: appointment.clientId } });
      if (!record) {
        // Doctor's own patient booked by the clinic: not a BD contact, BD does not call them
        if (appointment.appointmentSource === 'clinic_own' && !(await this.isBdStaff(appointment.bookedById))) {
          return;
        }
        const clientUser = await this.usersRepository.findOne({ where: { id: appointment.clientId } });
        if (!clientUser) return;
        try {
          record = await this.customerRecordsRepository.save(
            this.customerRecordsRepository.create({ customerId: appointment.clientId }),
          );
        } catch {
          record = await this.customerRecordsRepository.findOne({ where: { customerId: appointment.clientId } });
        }
        if (!record) return;
      }

      const clientName = appointment.client
        ? `${appointment.client.firstName || ''} ${appointment.client.lastName || ''}`.trim()
        : appointment.clientDetails?.fullName || 'Client';
      const treatment = appointment.service?.treatment?.name || 'Treatment';
      const tz = BUSINESS_TIMEZONE;
      const title = `Κλήση επιβεβαίωσης: ${clientName} - ${treatment}`;

      const saved = await this.crmActionsRepository.save(
        this.crmActionsRepository.create({
          customerId: record.id,
          salespersonId: ownerId,
          actionType: 'confirmation_call_reminder',
          title,
          therapy: treatment,
          clinic: appointment.clinic?.name,
          description: `Καλέστε τον πελάτη για επιβεβαίωση του ραντεβού στις ${formatDateTimeInTz(appointment.startTime, tz)} στο ${appointment.clinic?.name || 'ιατρείο'}.`,
          status: 'pending',
          priority: 'high',
          dueDate,
          reminderDate: dueDate,
          relatedAppointmentId: appointment.id,
          metadata: {
            automationRule: CONFIRMATION_RULE_ID,
            createdBy: 'system',
            appointmentId: appointment.id,
            appointmentStart: startIso,
            appointmentStatus: status,
            leadRule: CONFIRMATION_LEAD_RULE,
            workflow: 'call_center_confirmation',
          },
        }),
      );

      await this.notifyTaskAssigned(ownerId, saved.id, title, dueDate);
      this.eventEmitter.emit('automated.task.created', saved);
    } catch (error) {
      this.logger.error(`Failed to sync confirmation task for appointment ${appointmentId}: ${error?.message}`, error?.stack);
    }
  }

  /** Open "new online booking" tasks of an appointment are closed with it (cancel / finish). */
  private async closeOnlineBookingTasks(appointmentId: string, status: 'completed' | 'cancelled', reason: string): Promise<void> {
    const open = await this.crmActionsRepository
      .createQueryBuilder('a')
      .where('a.relatedAppointmentId = :appointmentId', { appointmentId })
      .andWhere('a.status IN (:...open)', { open: OPEN_TASK_STATUSES })
      .andWhere("a.metadata ->> 'automationRule' = :rule", { rule: ONLINE_BOOKING_RULE_ID })
      .getMany();
    for (const task of open) {
      await this.crmActionsRepository.update(task.id, {
        status,
        completedAt: status === 'completed' ? new Date() : task.completedAt,
        metadata: { ...(task.metadata || {}), closedBy: 'system', closedReason: reason },
      } as any);
    }
  }

  /**
   * The customer booked online: ONE task «Νέο online ραντεβού – επιβεβαίωσε» for the person
   * responsible (the customer's salesperson, else an admin), created once per appointment.
   * Not for a clinic's own patient, a past appointment, or a booking made long ago.
   */
  private async ensureOnlineBookingTask(appointment: Appointment): Promise<void> {
    const now = new Date();
    if (new Date(appointment.startTime).getTime() <= now.getTime()) return;
    const bookedAt = appointment.createdAt ? new Date(appointment.createdAt).getTime() : now.getTime();
    if (now.getTime() - bookedAt > ONLINE_BOOKING_TASK_WINDOW_MS) return;

    const existing = await this.crmActionsRepository
      .createQueryBuilder('a')
      .where('a.relatedAppointmentId = :appointmentId', { appointmentId: appointment.id })
      .andWhere("a.metadata ->> 'automationRule' = :rule", { rule: ONLINE_BOOKING_RULE_ID })
      .getCount();
    if (existing > 0) return; // once per appointment, whatever its state now

    let record = await this.customerRecordsRepository.findOne({ where: { customerId: appointment.clientId } });
    if (!record) {
      if (appointment.appointmentSource === 'clinic_own') return;
      try {
        record = await this.customerRecordsRepository.save(
          this.customerRecordsRepository.create({ customerId: appointment.clientId }),
        );
      } catch {
        record = await this.customerRecordsRepository.findOne({ where: { customerId: appointment.clientId } });
      }
      if (!record) return;
    }

    const ownerId = await this.resolveOwnerId(appointment);
    if (!ownerId) {
      this.logger.warn(`No admin found to own the online-booking task of appointment ${appointment.id}`);
      return;
    }

    const clientName = appointment.client
      ? `${appointment.client.firstName || ''} ${appointment.client.lastName || ''}`.trim()
      : appointment.clientDetails?.fullName || 'Πελάτης';
    const phone = appointment.client?.phone || appointment.clientDetails?.phone || '-';
    const treatment = appointment.service?.treatment?.name || 'Θεραπεία';
    const clinicName = appointment.clinic?.name || '-';
    const title = `Νέο online ραντεβού – επιβεβαίωσε: ${clientName} - ${treatment}`;
    const dueDate = automaticTaskDueDate();

    const saved = await this.crmActionsRepository.save(
      this.crmActionsRepository.create({
        customerId: record.id,
        salespersonId: ownerId,
        actionType: 'call',
        title,
        therapy: treatment,
        clinic: appointment.clinic?.name,
        description: [
          'Ο πελάτης έκλεισε ραντεβού online. Καλέστε για επιβεβαίωση.',
          `Πελάτης: ${clientName}`,
          `Κινητό: ${phone}`,
          `Θεραπεία: ${treatment}`,
          `Κλινική: ${clinicName}`,
          `Ημερομηνία: ${athensDateTime(appointment.startTime)}`,
        ].join('\n'),
        status: 'pending',
        priority: 'high',
        dueDate,
        reminderDate: dueDate,
        relatedAppointmentId: appointment.id,
        metadata: {
          automationRule: ONLINE_BOOKING_RULE_ID,
          createdBy: 'system',
          appointmentId: appointment.id,
        },
      }),
    );
    await this.notifyTaskAssigned(ownerId, saved.id, title, dueDate);
    this.eventEmitter.emit('automated.task.created', saved);
  }

  /**
   * The customer cancelled or rescheduled through the app / website: the person responsible for
   * the appointment and every Super Admin get a task (with push) and an email carrying the
   * customer's name, mobile, treatment, clinic, date and who made the change.
   */
  async createClientChangeTasks(
    appointmentId: string,
    kind: 'cancelled' | 'rescheduled',
    opts: { actorId?: string | null; previousStart?: Date | string | null } = {},
  ): Promise<number> {
    if (!appointmentId) return 0;
    try {
      const appointment = await this.appointmentsRepository.findOne({
        where: { id: appointmentId },
        relations: ['client', 'clinic', 'service', 'service.treatment', 'bookedBy'],
      });
      if (!appointment || !appointment.clientId || appointment.clientId === WALK_IN_DUMMY_ID) return 0;
      // Only changes made by the customer; staff changes already notify staff the usual way.
      if (!opts.actorId || opts.actorId !== appointment.clientId) return 0;

      let record = await this.customerRecordsRepository.findOne({ where: { customerId: appointment.clientId } });
      if (!record) {
        // A clinic's own patient is not a BeautyDoctors contact
        if (appointment.appointmentSource === 'clinic_own' && !(await this.isBdStaff(appointment.bookedById))) return 0;
        try {
          record = await this.customerRecordsRepository.save(
            this.customerRecordsRepository.create({ customerId: appointment.clientId }),
          );
        } catch {
          record = await this.customerRecordsRepository.findOne({ where: { customerId: appointment.clientId } });
        }
        if (!record) return 0;
      }

      const superAdmins = await this.usersRepository.find({
        select: ['id'],
        where: { role: UserRole.SUPER_ADMIN, isActive: true },
      });
      const ownerId = await this.resolveOwnerId(appointment);
      const recipients = [...new Set([ownerId, ...superAdmins.map((u) => u.id)].filter(Boolean) as string[])];
      if (recipients.length === 0) return 0;

      const clientName = appointment.client
        ? `${appointment.client.firstName || ''} ${appointment.client.lastName || ''}`.trim()
        : appointment.clientDetails?.fullName || 'Πελάτης';
      const phone = appointment.client?.phone || appointment.clientDetails?.phone || '-';
      const treatment = appointment.service?.treatment?.name || 'Θεραπεία';
      const clinicName = appointment.clinic?.name || '-';
      const when = athensDateTime(appointment.startTime);
      const before = opts.previousStart ? athensDateTime(opts.previousStart) : null;
      const isCancel = kind === 'cancelled';
      const heading = isCancel ? 'Ακύρωση ραντεβού από πελάτη' : 'Αλλαγή ραντεβού από πελάτη';
      const title = `${isCancel ? 'Ακύρωση από πελάτη' : 'Αλλαγή ώρας από πελάτη'}: ${clientName} - ${treatment}`;
      const lines = [
        `Πελάτης: ${clientName}`,
        `Κινητό: ${phone}`,
        `Θεραπεία: ${treatment}`,
        `Κλινική: ${clinicName}`,
        isCancel || !before ? `Ημερομηνία: ${when}` : `Ημερομηνία: ${before} → ${when} (αναμένει επιβεβαίωση)`,
        `${isCancel ? 'Ακύρωση' : 'Αλλαγή'} από: ${clientName} (πελάτης, μέσω εφαρμογής)`,
      ];
      // Automatic tasks are always due at 08:00 on a working day
      const now = automaticTaskDueDate();
      let created = 0;

      for (const recipientId of recipients) {
        // One open task per person and appointment change
        const existing = await this.crmActionsRepository
          .createQueryBuilder('a')
          .where('a.relatedAppointmentId = :appointmentId', { appointmentId })
          .andWhere('a.salespersonId = :recipientId', { recipientId })
          .andWhere('a.status IN (:...open)', { open: OPEN_TASK_STATUSES })
          .andWhere("a.metadata ->> 'automationRule' = :rule", { rule: CLIENT_CHANGE_RULE_ID })
          .andWhere("a.metadata ->> 'changeKind' = :kind", { kind })
          .getOne();
        if (!existing) {
          const saved = await this.crmActionsRepository.save(
            this.crmActionsRepository.create({
              customerId: record.id,
              salespersonId: recipientId,
              actionType: 'call',
              title,
              therapy: treatment,
              clinic: appointment.clinic?.name,
              description: lines.join('\n'),
              status: 'pending',
              priority: 'high',
              dueDate: now,
              reminderDate: now,
              relatedAppointmentId: appointment.id,
              metadata: {
                automationRule: CLIENT_CHANGE_RULE_ID,
                createdBy: 'system',
                appointmentId: appointment.id,
                changeKind: kind,
              },
            }),
          );
          created++;
          await this.notifyTaskAssigned(recipientId, saved.id, title, now);
          this.eventEmitter.emit('automated.task.created', saved);
        }
        try {
          await this.notificationsService.sendTriggeredNotification(
            NotificationTrigger.ADMIN_ALERT,
            recipientId,
            { title: `${heading}: ${clientName}`, message: lines.join('\n') },
            { channels: [NotificationType.EMAIL] },
          );
        } catch (e: any) {
          this.logger.warn(`Client ${kind} email to ${recipientId} failed: ${e?.message || e}`);
        }
      }
      return created;
    } catch (error) {
      this.logger.error(`Failed to create client ${kind} tasks for appointment ${appointmentId}: ${error?.message}`, error?.stack);
      return 0;
    }
  }

  /**
   * Safety net for every booking path (incl. edits that emit no event): makes sure each
   * upcoming active appointment has its one confirmation task at the right time and that
   * open confirmation tasks of cancelled/finished appointments are closed.
   */
  async reconcileConfirmationTasks(daysAhead = 60): Promise<{ synced: number }> {
    const now = new Date();
    const horizon = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
    const ids = new Set<string>();

    const upcoming = await this.appointmentsRepository.find({
      select: ['id'],
      where: { startTime: Between(now, horizon), status: In(ACTIVE_STATUSES as AppointmentStatus[]) },
    });
    upcoming.forEach(a => ids.add(a.id));

    const openTasks = await this.crmActionsRepository
      .createQueryBuilder('action')
      .select(['action.id', 'action.relatedAppointmentId'])
      .where('action.status IN (:...open)', { open: OPEN_TASK_STATUSES })
      .andWhere("action.actionType = 'confirmation_call_reminder'")
      .andWhere('action.relatedAppointmentId IS NOT NULL')
      .getMany();
    openTasks.forEach(t => ids.add(t.relatedAppointmentId));

    for (const id of ids) {
      await this.syncConfirmationTask(id);
    }
    return { synced: ids.size };
  }

  async getOverdueTasks(salespersonId?: string): Promise<CrmAction[]> {
    const query = this.crmActionsRepository
      .createQueryBuilder('action')
      .where('action.status IN (:...open)', { open: OPEN_TASK_STATUSES })
      .andWhere('action.dueDate < :now', { now: new Date() })
      .leftJoinAndSelect('action.customer', 'customer');

    if (salespersonId) {
      query.andWhere('action.salespersonId = :salespersonId', { salespersonId });
    }

    return query.orderBy('action.dueDate', 'ASC').getMany();
  }

  async runTaskAutomationCheck(): Promise<{ tasksCreated: number; overdueTasks: number }> {
    const before = await this.crmActionsRepository.count({ where: { actionType: 'confirmation_call_reminder' } });
    try {
      await this.reconcileConfirmationTasks();
    } catch (error) {
      this.logger.error('Error during confirmation task reconciliation', error as any);
    }
    const after = await this.crmActionsRepository.count({ where: { actionType: 'confirmation_call_reminder' } });

    try {
      const remindersSent = await this.sendTaskReminders();
      this.logger.log(`Sent ${remindersSent} task reminders.`);
    } catch (error) {
      this.logger.error('Error during sendTaskReminders', error as any);
    }

    // Overdue is derived (open + dueDate < now); there is no 'overdue' status to write.
    const overdue = await this.getOverdueTasks();
    return { tasksCreated: Math.max(0, after - before), overdueTasks: overdue.length };
  }

  async sendTaskReminders(): Promise<number> {
    let remindersSent = 0;
    const now = new Date();

    const tasksToRemind = await this.crmActionsRepository.createQueryBuilder('action')
      .where('action.status IN (:...open)', { open: OPEN_TASK_STATUSES })
      .andWhere('action.reminderDate <= :now', { now })
      .andWhere("action.metadata->>'reminderSent' IS NULL")
      .andWhere('action.salespersonId IS NOT NULL')
      .getMany();

    for (const task of tasksToRemind) {
      try {
        await this.notificationsService.create(
          task.salespersonId,
          NotificationType.PUSH,
          'Υπενθύμιση Εργασίας',
          `Υπενθύμιση: Η εργασία «${task.title}» λήγει ${task.dueDate ? formatDateTimeInTz(task.dueDate, BUSINESS_TIMEZONE) : 'τώρα'}.`,
          { actionId: task.id },
        );

        const metadata = task.metadata || {};
        metadata['reminderSent'] = true;
        await this.crmActionsRepository.update(task.id, { metadata });
        remindersSent++;
      } catch (e) {
        this.logger.error(`Failed to send reminder for task ${task.id}: ${e?.message}`);
      }
    }

    return remindersSent;
  }
}

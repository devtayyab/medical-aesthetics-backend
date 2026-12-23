import { foldedNameMatch } from '../../common/utils/name-search.util';
import { RecordPaymentDto } from '../clinics/dto/clinic.dto';
import { ConflictException, Injectable, NotFoundException, BadRequestException, ForbiddenException, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Appointment } from '../bookings/entities/appointment.entity';
import {
  Repository,
  Between,
  MoreThan,
  In,
  Brackets,
} from 'typeorm';
import { AppointmentHold } from './entities/appointment-hold.entity';
import { BlockedTimeSlot } from './entities/blocked-time-slot.entity';
import { peakRoomsInUse } from '../../common/utils/room-occupancy.util';
import { customerCancellationReason } from '../../common/utils/customer-visible.util';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { HoldSlotDto } from './dto/hold-slot.dto';
import { AppointmentStatus } from '../../common/enums/appointment-status.enum';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { Service } from '../clinics/entities/service.entity';

import { CrmService } from '../crm/crm.service';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../../common/enums/user-role.enum';
import { LeadStatus } from '../../common/enums/lead-status.enum';
import { CustomerRecord } from '../crm/entities/customer-record.entity';
import { Lead } from '../crm/entities/lead.entity';
import { forwardRef, Inject } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service';
import { APPOINTMENT_NOTIFY_EVENT } from '../events/appointment-notify.event';
import { USER_CREATED_BY_STAFF_EVENT } from '../users/account-setup.listener';
import { athensDate, isPlaceholderEmail } from '../notifications/utils/notification-format.util';
import { NotificationTrigger } from '../../common/enums/notification-trigger.enum';
import { NotificationType } from '../../common/enums/notification-type.enum';

import * as fs from 'fs';
import * as path from 'path';
import { VivaWalletService } from '../payments/viva-wallet.service';
import { FinancialService } from '../payments/financial.service';
import { formatDateInTz, formatTimeInTz, formatDateTimeInTz } from '../../common/utils/timezone.util';
import { formatInTimeZone } from 'date-fns-tz';
import { Clinic } from '../clinics/entities/clinic.entity';
import { RevenueFilters, buildPaidRevenueQuery, getPaidRevenueTotal, netPaidExpression, revenueDayRange } from '../payments/revenue.util';
import { PaymentMethod as RecordPaymentMethod, PaymentType } from '../payments/entities/payment-record.entity';
import { loadAppointmentDisplayContext, appointmentDoctor, appointmentTreatments } from './appointment-display.util';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class BookingsService {
  private readonly logPath = path.join(process.cwd(), 'logs', 'appointment-debug.log');

  private logDebug(msg: string, data?: any) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(msg, data ?? '');
    }
  }

  private isFreshaImportedNotes(notes?: string | null): boolean {
    if (!notes) return false;
    return /^\s*(απ[όο]|from)\s+fresha\b/i.test(String(notes));
  }

  private parseValidEndTime(startTime: Date, endTime?: Date | string | null): Date | null {
    if (!endTime) return null;
    const parsed = endTime instanceof Date ? endTime : new Date(endTime);
    if (isNaN(parsed.getTime()) || parsed.getTime() <= startTime.getTime()) return null;
    return parsed;
  }
  constructor(
    @InjectRepository(Appointment)
    private appointmentsRepository: Repository<Appointment>,
    @InjectRepository(AppointmentHold)
    private holdsRepository: Repository<AppointmentHold>,
    @InjectRepository(BlockedTimeSlot)
    private blockedTimeSlotsRepository: Repository<BlockedTimeSlot>,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(Service)
    private servicesRepository: Repository<Service>,
    @InjectRepository(CustomerRecord)
    private customerRecordsRepository: Repository<CustomerRecord>,
    @InjectRepository(Lead)
    private leadsRepository: Repository<Lead>,
    @Inject(forwardRef(() => CrmService))
    private crmService: CrmService,
    private eventEmitter: EventEmitter2,
    private vivaWalletService: VivaWalletService,
    private financialService: FinancialService,
    private notificationsService: NotificationsService,
  ) { }

  /**
   * Creates a 15-minute optimistic hold lock on a time slot to prevent
   * concurrent double-booking while the client proceeds through checkout.
   */
  async holdSlot(holdSlotDto: HoldSlotDto): Promise<AppointmentHold> {
    const { clinicId, serviceId, additionalServiceIds, providerId, startTime, endTime } = holdSlotDto;
    const holdStart = new Date(startTime);
    const holdEnd = new Date(endTime);

    const clinic: any = await this.appointmentsRepository.manager
      .getRepository(Clinic)
      .findOne({ where: { id: clinicId }, select: ['id', 'treatmentRooms'] as any });
    const maxRooms = Math.max(1, Number(clinic?.treatmentRooms) || 1);

    // Count overlapping active appointments in this clinic
    const overlappingAppointments = await this.appointmentsRepository
      .createQueryBuilder('apt')
      .where('apt.clinicId = :clinicId', { clinicId })
      .andWhere('apt.status IN (:...statuses)', {
        statuses: [
          AppointmentStatus.CONFIRMED,
          AppointmentStatus.PENDING,
          AppointmentStatus.PENDING_PAYMENT,
          AppointmentStatus.ARRIVED,
          AppointmentStatus.IN_PROGRESS,
        ],
      })
      .andWhere('apt.startTime < :holdEnd', { holdEnd })
      .andWhere('apt.endTime > :holdStart', { holdStart })
      .getMany();

    if (providerId && overlappingAppointments.some((a) => a.providerId === providerId)) {
      throw new ConflictException('Time slot is already booked');
    }

    // Count overlapping active holds in this clinic
    const overlappingHolds = await this.holdsRepository
      .createQueryBuilder('h')
      .where('h.clinicId = :clinicId', { clinicId })
      .andWhere('h.expiresAt > :now', { now: new Date() })
      .andWhere('h.startTime < :holdEnd', { holdEnd })
      .andWhere('h.endTime > :holdStart', { holdStart })
      .getMany();

    if (providerId && overlappingHolds.some((h) => h.providerId === providerId)) {
      throw new ConflictException('Time slot is currently held');
    }

    // A blocked slot without a provider takes one room (or the whole clinic when marked so).
    // Rooms are counted at their busiest moment inside the slot, not as a plain list length.
    const holdBlocks = await this.roomBlocksIn(clinicId, holdStart, holdEnd);
    const bookedPeak = holdBlocks.wholeClinic
      ? maxRooms
      : peakRoomsInUse([...overlappingAppointments, ...holdBlocks.blocks], holdStart, holdEnd);
    const heldPeak = holdBlocks.wholeClinic
      ? maxRooms
      : peakRoomsInUse([...overlappingAppointments, ...overlappingHolds, ...holdBlocks.blocks], holdStart, holdEnd);

    if (heldPeak >= maxRooms) {
      throw new ConflictException(
        bookedPeak >= maxRooms ? 'Time slot is already booked' : 'Time slot is currently held',
      );
    }

    const hold = this.holdsRepository.create({
      clinicId,
      serviceId,
      additionalServiceIds,
      providerId,
      startTime: holdStart,
      endTime: holdEnd,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000), // 15 minutes from now
    });

    return this.holdsRepository.save(hold);
  }

  /**
   * Finalizes appointment creation with fallback client resolution:
   * 1. Direct User lookup by ID.
   * 2. Walk-in details fuzzy match by email/phone.
   * 3. Robust "God Search" across CRM CustomerRecords and Leads.
   */
  async createAppointment(
    createAppointmentDto: CreateAppointmentDto & { appointmentSource?: 'clinic_own' | 'platform_broker', bookedById?: string },
    actor?: { id?: string; role?: string } | null,
  ): Promise<any> {
    let clientId = createAppointmentDto.clientId;

    // Status input is normalized server-side (e.g. 'completed' -> 'COMPLETED').
    if ((createAppointmentDto as any).status) {
      (createAppointmentDto as any).status = this.normalizeStatus((createAppointmentDto as any).status);
    }

    console.log('🚀 [BookingsService] createAppointment process started', {
      clientId,
      clinicId: createAppointmentDto.clinicId,
      startTime: createAppointmentDto.startTime,
      hasClientDetails: !!createAppointmentDto.clientDetails,
      phoneInDetails: createAppointmentDto.clientDetails?.phone
    });

    this.logDebug('--- BOOKING PROCESS STARTED ---', { clientId, hasDetails: !!createAppointmentDto.clientDetails });

    // Check if client exists as User
    let userExists = null;
    const WALK_IN_DUMMY_ID = '00000000-0000-0000-0000-000000000000';

    if (UUID_REGEX.test(clientId) && clientId !== WALK_IN_DUMMY_ID) {
      userExists = await this.usersRepository.findOne({ where: { id: clientId } });
    }

    // Lookup by Details if Walk-in or Not found as User
    if (!userExists && createAppointmentDto.clientDetails) {
      const { email, phone } = createAppointmentDto.clientDetails;
      userExists = await this.crmService.findClientUserByContact(email, phone);
      if (userExists) clientId = userExists.id;
    }

    // ROBUST FALLBACK: "God Search" for the ID in all relevant CRM tables
    if (!userExists && UUID_REGEX.test(clientId) && clientId !== WALK_IN_DUMMY_ID) {
      this.logDebug('🔍 [BookingsService] Robust fallback search for clientId:', { clientId });

      // 1. Check as CustomerRecord ID first (Often used in CRM deep links)
      const record = await this.customerRecordsRepository.findOne({ where: { id: clientId }, relations: ['customer'] });
      if (record && record.customer) {
        this.logDebug('✅ [BookingsService] Found as CustomerRecord, using linked User');
        userExists = record.customer;
        clientId = userExists.id;
      }

      // 2. Check as Lead Clinic Status ID
      if (!userExists) {
        const lStatus = await this.leadsRepository.manager.getRepository('LeadClinicStatus').findOne({
          where: { id: clientId },
          relations: ['lead']
        });
        if (lStatus && (lStatus as any).lead) {
          this.logDebug('✅ [BookingsService] Found as LeadClinicStatus, letting Lead logic handle conversion');
          clientId = (lStatus as any).lead.id;
          // Don't set userExists yet, let the lead conversion logic below run
        }
      }

      // 3. If still no USER, we might have a LEAD ID. 
      // If we found nothing yet, but clientId exists, the (!userExists) block below will check if it's a Lead.
    }

    if (!userExists) {
      // Try to find as Lead
      try {
        let lead = null;

        // 1. Try by provided ID if it's a valid UUID (and not dummy)
        if (UUID_REGEX.test(clientId) && clientId !== WALK_IN_DUMMY_ID) {
          try {
            lead = await this.crmService.getLead(clientId);
          } catch (err) { }
        }

        // 2. Try by phone/email from details if not found by ID
        if (!lead && createAppointmentDto.clientDetails) {
          const { email, phone } = createAppointmentDto.clientDetails;
          lead = await this.crmService.findLeadByContact(email, phone);
        }

        if (lead) {
          // Check if user with this email already exists (safety)
          const existingUser = await this.crmService.findClientUserByContact(lead.email, lead.phone);

          if (existingUser) {
            clientId = existingUser.id;
            userExists = existingUser;
          } else {
            // Convert Lead to User using CRM Service to ensure proper records
            try {
              let salespersonId = lead.assignedSalesId;
              if (salespersonId && UUID_REGEX.test(salespersonId)) {
                const salesExists = await this.usersRepository.findOne({ where: { id: salespersonId } });
                if (!salesExists) {
                  salespersonId = undefined;
                }
              } else {
                salespersonId = undefined;
              }

              const { user: savedUser } = await this.crmService.createCustomer({
                // Real email only; no placeholder addresses (item 18)
                email: lead.email || undefined,
                firstName: lead.firstName || 'Unknown',
                lastName: lead.lastName || 'Client',
                phone: lead.phone || undefined,
              }, salespersonId);

              clientId = savedUser.id;
              userExists = savedUser;

              // Link the lead to the new user so the CRM page can find its appointments
              await this.leadsRepository.update(lead.id, {
                status: LeadStatus.APPOINTMENT_SCHEDULED as any,
                metadata: {
                  ...(lead.metadata || {}),
                  convertedToUserId: savedUser.id,
                  convertedToCustomerId: savedUser.id
                }
              });
            } catch (createErr) {
              console.error('createCustomer failed during booking:', createErr);
              const retryUser = await this.crmService.findClientUserByContact(lead.email, lead.phone);
              if (retryUser) {
                clientId = retryUser.id;
                userExists = retryUser;
              } else {
                throw createErr;
              }
            }
          }
        } else {
          // If still not found, and we have client details, create a new customer
          if (createAppointmentDto.clientDetails) {
            try {
              const fullName = createAppointmentDto.clientDetails.fullName || 'Guest Client';
              const nameParts = fullName.trim().split(/\s+/);
              const firstName = nameParts[0] || 'Unknown';
              const lastName = nameParts.slice(1).join(' ') || 'Client';
              // A clinic account (owner, doctor, secretary) that books someone nobody knows yet is
              // booking its OWN patient: that person never becomes a Beauty Doctors customer, whatever
              // the screen sent as the source. (A mobile or email already known as a lead or customer
              // was matched above and never reaches this point.)
              const isClinicOwnClient =
                createAppointmentDto.appointmentSource === 'clinic_own' || this.isClinicAccountRole(actor?.role);
              console.log(`🔍 [BookingsService] Attempting to create new ${isClinicOwnClient ? 'clinic-own client' : 'customer in CRM'}...`);
              const { user: savedUser } = isClinicOwnClient
                ? await this.crmService.createClinicOwnClient({
                    email: createAppointmentDto.clientDetails.email || undefined,
                    firstName,
                    lastName,
                    phone: createAppointmentDto.clientDetails.phone || undefined,
                  }, createAppointmentDto.clinicId)
                : await this.crmService.createCustomer({
                    // Real email only; no placeholder addresses (item 18)
                    email: createAppointmentDto.clientDetails.email || undefined,
                    firstName,
                    lastName,
                    phone: createAppointmentDto.clientDetails.phone || undefined,
                  });
              clientId = savedUser.id;
              userExists = savedUser;
              console.log('✅ [BookingsService] CRM Customer created:', { clientId: savedUser.id });
            } catch (createErr) {
              console.error('Failed to create guest customer during booking:', createErr);
              const retryUser = await this.crmService.findClientUserByContact(
                createAppointmentDto.clientDetails.email,
                createAppointmentDto.clientDetails.phone,
              );
              if (retryUser) {
                clientId = retryUser.id;
                userExists = retryUser;
                console.log('⚠️ [BookingsService] createCustomer failed, but found existing user on retry:', retryUser.id);
              } else {
                // Only surface our own HTTP error messages; raw DB errors leak schema details.
                throw new BadRequestException(createErr instanceof HttpException ? `Failed to create guest record: ${createErr.message}` : 'Failed to create guest record');
              }
            }
          } else {
            console.error('❌ [BookingsService] Client identification failed. Details:', {
              clientId,
              clinicId: createAppointmentDto.clinicId,
              serviceId: createAppointmentDto.serviceId,
            });
            throw new NotFoundException(`Client not found as User or Lead: ${clientId}. Please ensure client details are provided for guest bookings.`);
          }
        }
      } catch (e) {
        if (e instanceof NotFoundException || e instanceof BadRequestException) throw e;
        console.error('Lead lookup/conversion failed:', e);
        throw new BadRequestException(e instanceof HttpException ? `Client identification failed: ${e.message}` : 'Client identification failed');
      }
    }

    // MANDATORY FIELD CHECK: Mobile number is required for appointment booking
    const phone = userExists?.phone || createAppointmentDto.clientDetails?.phone;
    if (!phone) {
      throw new BadRequestException('Client mobile number is mandatory for appointment booking');
    }

    // Require email verification before a customer can book online (Urgent #10)
    if (
      actor?.role &&
      String(actor.role).toLowerCase() === UserRole.CLIENT &&
      userExists &&
      userExists.role === UserRole.CLIENT &&
      userExists.isEmailVerified === false &&
      process.env.ENABLE_EMAIL_VERIFICATION !== 'false'
    ) {
      throw new ForbiddenException(
        'Παρακαλούμε επιβεβαιώστε πρώτα το email σας πριν κλείσετε ραντεβού. / Please verify your email address before booking an appointment.',
      );
    }

    let providerId = createAppointmentDto.providerId;

    // The provider is the DOCTOR of the appointment (QA #34). A salesperson, owner or
    // secretary who books is stored in bookedById, never as the provider.
    if (providerId) {
      const chosen = await this.usersRepository.findOne({ where: { id: providerId }, select: ['id', 'role'] as any });
      if (!chosen || String(chosen.role || '').toLowerCase() !== UserRole.DOCTOR) {
        providerId = undefined;
      }
    }

    // Only auto-assign when the logged-in actor is themselves a DOCTOR of this clinic.
    // Bookings created by sales, clients, owners or admins without choosing a doctor stay unassigned (null).
    if (!providerId && actor?.id && String(actor.role || '').toLowerCase() === UserRole.DOCTOR) {
      const actorDoctor = await this.usersRepository.findOne({
        where: { id: actor.id, assignedClinicId: createAppointmentDto.clinicId, role: UserRole.DOCTOR, isActive: true } as any,
      });
      if (actorDoctor) {
        providerId = actorDoctor.id;
      }
    }

    // --- ENHANCED: Beauty Doctors Client / Member Recognition (by mobile, email, CRM record & lead) ---
    let isBeautyDoctorsClient = false;
    let representativeId = createAppointmentDto.representativeId || null;
    const isClinicOwnProfile = Boolean((userExists as any)?.profile?.clinicOwnClient);
    const isFreshaNotes = this.isFreshaImportedNotes(createAppointmentDto.notes);

    const lookupEmail =
      (userExists?.email && !isPlaceholderEmail(userExists.email) ? userExists.email : undefined) ||
      (createAppointmentDto.clientDetails?.email && !isPlaceholderEmail(createAppointmentDto.clientDetails.email)
        ? createAppointmentDto.clientDetails.email
        : undefined);
    const lookupPhone = userExists?.phone || createAppointmentDto.clientDetails?.phone || undefined;

    // Always check existing CRM records AND CRM leads by normalized mobile / real email,
    // regardless of whether a clinic secretariat / representativeId is set.
    const matchedLead = (lookupPhone || lookupEmail)
      ? await this.crmService.findLeadByContact(lookupEmail, lookupPhone).catch(() => null)
      : null;

    const existingCustomerRecord = userExists
      ? await this.customerRecordsRepository.findOne({ where: { customerId: userExists.id } })
      : null;

    if (
      Boolean((userExists as any)?.isBeautyDoctorsMember) ||
      Boolean(matchedLead) ||
      Boolean(existingCustomerRecord) ||
      isFreshaNotes ||
      // A source sent by a clinic account proves nothing: for them only a real match (member,
      // lead, CRM record, Fresha import) makes the customer ours.
      (createAppointmentDto.appointmentSource === 'platform_broker' && !this.isClinicAccountRole(actor?.role)) ||
      (!this.isClinicAccountRole(actor?.role) && !isClinicOwnProfile)
    ) {
      isBeautyDoctorsClient = true;
    }

    // A booking the client made themselves (app / website) is not assigned to any salesperson.
    if ((createAppointmentDto as any).selfBooked) {
      representativeId = null;
    } else if (!representativeId && existingCustomerRecord?.assignedSalespersonId) {
      representativeId = existingCustomerRecord.assignedSalespersonId;
    } else if (!representativeId && matchedLead?.assignedSalesId) {
      representativeId = matchedLead.assignedSalesId;
    }

    // A customer recognised by mobile number who has no real email yet takes the email typed
    // at this booking (or the one on their CRM lead). Only when staff make the booking.
    if (userExists && String(actor?.role || '').toLowerCase() !== UserRole.CLIENT) {
      await this.crmService
        .backfillClientEmail(userExists, [createAppointmentDto.clientDetails?.email, matchedLead?.email])
        .catch(() => undefined);
    }

    // Persist Beauty Doctors Member status on the customer profile and link matched lead
    if (userExists && isBeautyDoctorsClient) {
      const updates: Partial<User> = {};
      if (!(userExists as any).isBeautyDoctorsMember) {
        (userExists as any).isBeautyDoctorsMember = true;
        updates.isBeautyDoctorsMember = true;
      }
      if (isClinicOwnProfile && (matchedLead || existingCustomerRecord || isFreshaNotes)) {
        const cleanedProfile = { ...((userExists as any).profile || {}) };
        delete cleanedProfile.clinicOwnClient;
        (userExists as any).profile = cleanedProfile;
        updates.profile = cleanedProfile;
      }
      if (Object.keys(updates).length > 0) {
        await this.usersRepository.update(userExists.id, updates as any);
      }
      if (!existingCustomerRecord) {
        await this.crmService.createCustomerRecord(
          userExists.id,
          matchedLead?.assignedSalesId || undefined,
        ).catch(() => undefined);
      }
      if (matchedLead && !(matchedLead.metadata as any)?.convertedToUserId) {
        await this.leadsRepository.update(matchedLead.id, {
          metadata: {
            ...(matchedLead.metadata || {}),
            convertedToUserId: userExists.id,
            convertedToCustomerId: userExists.id,
          },
        } as any).catch(() => undefined);
      }
    }

    const effectiveSource: 'clinic_own' | 'platform_broker' =
      isFreshaNotes
        ? 'platform_broker'
        : (createAppointmentDto.appointmentSource === 'clinic_own' ||
            this.isClinicAccountRole(actor?.role) ||
            (isClinicOwnProfile && !isBeautyDoctorsClient))
        ? 'clinic_own'
        : (createAppointmentDto.appointmentSource || 'platform_broker');

    // Always populate clientDetails (fullName, phone, real email) so it is never saved NULL/empty
    const incomingDetails: any = createAppointmentDto.clientDetails || {};
    const userFullName = userExists
      ? `${userExists.firstName || ''} ${userExists.lastName || ''}`.trim()
      : '';
    const leadFullName = matchedLead
      ? `${matchedLead.firstName || ''} ${matchedLead.lastName || ''}`.trim()
      : '';
    const cleanIncomingEmail =
      incomingDetails.email && !isPlaceholderEmail(incomingDetails.email)
        ? String(incomingDetails.email).trim().toLowerCase()
        : '';
    const cleanUserEmail =
      userExists?.email && !isPlaceholderEmail(userExists.email)
        ? String(userExists.email).trim().toLowerCase()
        : '';
    const cleanLeadEmail =
      matchedLead?.email && !isPlaceholderEmail(matchedLead.email)
        ? String(matchedLead.email).trim().toLowerCase()
        : '';
    const resolvedClientDetails = {
      fullName: String(incomingDetails.fullName || '').trim() || userFullName || leadFullName || 'Client',
      phone: String(incomingDetails.phone || '').trim() || userExists?.phone || matchedLead?.phone || '',
      email: cleanIncomingEmail || cleanUserEmail || cleanLeadEmail || '',
    };

    const parsedStartTime = new Date(createAppointmentDto.startTime);
    const explicitEndTime = this.parseValidEndTime(parsedStartTime, createAppointmentDto.endTime);

    const appointmentData: Partial<Appointment> = {
      ...createAppointmentDto,
      clientId,
      providerId: providerId ?? null,
      startTime: parsedStartTime,
      endTime: explicitEndTime || parsedStartTime,
      appointmentSource: effectiveSource,
      clientDetails: resolvedClientDetails,
      bookedById: (createAppointmentDto.bookedById && createAppointmentDto.bookedById !== clientId) ? createAppointmentDto.bookedById : null,
      isBeautyDoctorsClient,
      representativeId,
      disableNotifications:
        Boolean((createAppointmentDto as any).disableNotifications) ||
        isFreshaNotes,
    };

    // Auto-set totalAmount based on all selected services unless staff explicitly provided a price (including €0)
    const allIds = [createAppointmentDto.serviceId, ...(createAppointmentDto.additionalServiceIds || [])];
    const services = await this.servicesRepository.find({ where: { id: In(allIds) }, relations: ['treatment'] });
    
    const hasExplicitTotal =
      appointmentData.totalAmount !== undefined &&
      appointmentData.totalAmount !== null &&
      Number.isFinite(Number(appointmentData.totalAmount)) &&
      Number(appointmentData.totalAmount) >= 0;
    if (hasExplicitTotal) {
      appointmentData.totalAmount = Number(appointmentData.totalAmount);
    } else {
      const totalPrice = services.reduce((sum, s) => sum + Number(s.price), 0);
      appointmentData.totalAmount = totalPrice;
    }

    // Respect explicitly specified valid endTime across all roles (admin, salespeople,
    // secretaries, clinics, etc.). Only fall back to the sum of treatment durations
    // when no valid endTime was provided.
    if (explicitEndTime) {
      appointmentData.endTime = explicitEndTime;
      (createAppointmentDto as any).endTime = explicitEndTime.toISOString();
    } else {
      const totalDurationMinutes = services.reduce((sum, s) => sum + (Number((s as any).durationMinutes) || 0), 0);
      const fallbackMinutes = totalDurationMinutes > 0 ? totalDurationMinutes : 30;
      appointmentData.endTime = new Date(parsedStartTime.getTime() + fallbackMinutes * 60000);
      (createAppointmentDto as any).endTime = appointmentData.endTime.toISOString();
    }

    // Same rules as edit/reschedule: past times (admin only), opening hours, end by closing,
    // blocked time. Appointment overlaps are checked just below (with the pending-payment rule).
    await this.assertSlotBookable({
      clinicId: createAppointmentDto.clinicId,
      providerId: providerId ?? null,
      representativeId,
      startTime: appointmentData.startTime as Date,
      endTime: appointmentData.endTime as Date,
      actorRole: actor?.role,
      skipAppointmentConflicts: true,
    });

    // Attendance / completion statuses only from the appointment start time.
    if (appointmentData.status && BookingsService.STARTED_ONLY_STATUSES.includes(appointmentData.status as AppointmentStatus)) {
      this.assertAppointmentStarted(appointmentData as Appointment, `Status ${appointmentData.status}`);
    }

    // Payments (cash/card at the clinic) only from the appointment start time (QA #12).
    // The online Viva prepayment (paymentMethod 'card' -> PENDING_PAYMENT + payment URL) and
    // gift cards are not affected: they never set advancePaymentAmount here.
    const onlineMethods = ['card', 'gift_card', 'viva'];
    if (
      Number(createAppointmentDto.advancePaymentAmount || 0) > 0 &&
      !onlineMethods.includes(String(createAppointmentDto.paymentMethod || '').toLowerCase())
    ) {
      this.assertAppointmentStarted(appointmentData as Appointment, 'Recording a payment');
    }

    // 🔴 GIFT CARDS — BACKEND HARD BLOCK
    if (createAppointmentDto.giftCardCode) {
      const hasIneligibleService = services.some(s => !s.giftCardEligible && !s.treatment?.giftCardEligible);
      if (hasIneligibleService) {
        throw new BadRequestException('Gift cards cannot be used for medical consultations, procedures, injectables, or any non-eligible service.');
      }
    }

    if (createAppointmentDto.additionalServiceIds) {
      appointmentData.additionalServiceIds = createAppointmentDto.additionalServiceIds;
    }

    // Check for overlapping appointments respecting clinic.treatmentRooms capacity
    const newStart = new Date(appointmentData.startTime as Date);
    const newEnd = new Date(appointmentData.endTime as Date);

    const clinicMeta: any = await this.appointmentsRepository.manager
      .getRepository(Clinic)
      .findOne({ where: { id: createAppointmentDto.clinicId }, select: ['id', 'treatmentRooms'] as any });
    const maxRooms = Math.max(1, Number(clinicMeta?.treatmentRooms) || 1);

    const conflictingAppointments = await this.appointmentsRepository.createQueryBuilder('apt')
      .where('apt.clinicId = :clinicId', { clinicId: createAppointmentDto.clinicId })
      .andWhere('apt.status IN (:...statuses)', {
        statuses: [
          AppointmentStatus.CONFIRMED,
          AppointmentStatus.PENDING,
          AppointmentStatus.PENDING_PAYMENT,
          AppointmentStatus.ARRIVED,
          AppointmentStatus.IN_PROGRESS,
        ],
      })
      .andWhere('apt.startTime < :newEnd', { newEnd })
      .andWhere('apt.endTime > :newStart', { newStart })
      .getMany();

    const WALK_IN_DUMMY = '00000000-0000-0000-0000-000000000000';
    const isSameClientApt = (apt: Appointment): boolean => {
      if (clientId !== WALK_IN_DUMMY && apt.clientId === clientId) return true;
      if (
        createAppointmentDto.clientDetails?.email &&
        apt.clientDetails?.email &&
        apt.clientDetails.email.toLowerCase() === createAppointmentDto.clientDetails.email.toLowerCase()
      ) {
        return true;
      }
      if (
        createAppointmentDto.clientDetails?.phone &&
        apt.clientDetails?.phone &&
        apt.clientDetails.phone.replace(/\D/g, '').slice(-10) ===
          createAppointmentDto.clientDetails.phone.replace(/\D/g, '').slice(-10)
      ) {
        return true;
      }
      return false;
    };

    // Idempotency & duplicate-booking protection: if the exact same client/clinic/service/slot
    // was just created (e.g. accidental double-click or retry after a transient timeout),
    // return the existing appointment instead of creating a duplicate (especially important
    // for multi-room clinics where room #2 would otherwise accept the duplicate!).
    const identicalExisting = conflictingAppointments.find(
      (apt) =>
        apt.status !== AppointmentStatus.PENDING_PAYMENT &&
        isSameClientApt(apt) &&
        String(apt.serviceId) === String(createAppointmentDto.serviceId) &&
        new Date(apt.startTime).getTime() === newStart.getTime() &&
        new Date(apt.endTime).getTime() === newEnd.getTime(),
    );
    if (identicalExisting) {
      const ageMs = Date.now() - new Date(identicalExisting.createdAt).getTime();
      if (ageMs >= 0 && ageMs <= 120 * 1000) {
        console.log(`♻️ [BookingsService] Returning recently created identical appointment (${identicalExisting.id}) to prevent duplicate booking.`);
        return this.findById(identicalExisting.id);
      }
      throw new ConflictException('This client already has an identical appointment booked at this time.');
    }

    const activeOverlaps: Appointment[] = [];
    for (const apt of conflictingAppointments) {
      // Remove abandoned PENDING_PAYMENT of the same client so they can re-book cleanly
      if (apt.status === AppointmentStatus.PENDING_PAYMENT && isSameClientApt(apt)) {
        console.log(`🔄 [BookingsService] Removing previous pending payment appointment (${apt.id}) for same client so they can re-book.`);
        if (apt.giftCardId) {
          await this.releaseGiftCardClaim(apt.id, {
            id: apt.giftCardId,
            balance: Number(apt.giftCardBalanceBefore ?? apt.giftCardAmountRedeemed ?? 0),
          });
        }
        await this.appointmentsRepository.remove(apt);
        continue;
      }
      activeOverlaps.push(apt);
    }

    // Same doctor cannot be double-booked simultaneously
    if (providerId && activeOverlaps.some((apt) => apt.providerId && String(apt.providerId) === String(providerId))) {
      this.logDebug('❌ [BookingsService] Conflict detected: Provider already booked.', {
        providerId,
        requestedTime: { start: newStart, end: newEnd },
      });
      throw new ConflictException(BookingsService.SLOT_UNAVAILABLE_MESSAGE);
    }

    // Clinic room capacity check: allow up to clinic.treatmentRooms simultaneous appointments
    // (a blocked slot without a provider occupies one room as well).
    // Counted at the busiest moment inside the new appointment, not as a plain list length.
    const createBlocks = await this.roomBlocksIn(createAppointmentDto.clinicId, newStart, newEnd);
    const createPeak = createBlocks.wholeClinic
      ? maxRooms
      : peakRoomsInUse([...activeOverlaps, ...createBlocks.blocks], newStart, newEnd);
    if (createPeak >= maxRooms) {
      this.logDebug('❌ [BookingsService] Conflict detected: All treatment rooms occupied.', {
        activeOverlaps: activeOverlaps.length,
        maxRooms,
        requestedTime: { start: newStart, end: newEnd },
      });
      throw new ConflictException(BookingsService.SLOT_UNAVAILABLE_MESSAGE);
    }

    // If holdId provided, validate and remove hold
    if (createAppointmentDto.holdId) {
      console.log('🔍 [BookingsService] Hold ID provided, validating and removing hold:', createAppointmentDto.holdId);
      const hold = await this.holdsRepository.findOne({
        where: { id: createAppointmentDto.holdId },
      });

      if (!hold || hold.expiresAt < new Date()) {
        console.log('❌ [BookingsService] Hold expired or not found.');
        throw new ConflictException('Hold has expired');
      }

      await this.holdsRepository.delete(hold.id);
      console.log('✅ [BookingsService] Hold successfully removed.');
    }

    // Process Gift Card if provided
    let payableAmount = appointmentData.totalAmount;
    let validGiftCard = null;

    if (createAppointmentDto.giftCardCode) {
      validGiftCard = await this.financialService.validateGiftCard(createAppointmentDto.giftCardCode);
      if (validGiftCard && validGiftCard.valid) {
        appointmentData.giftCardId = validGiftCard.id;
        appointmentData.giftCardBalanceBefore = validGiftCard.balance;
        
        const discount = Math.min(validGiftCard.balance, appointmentData.totalAmount);
        appointmentData.giftCardAmountRedeemed = discount;
        payableAmount = appointmentData.totalAmount - discount;
        
        // If fully paid by gift card, override payment method and status
        if (payableAmount <= 0) {
          appointmentData.status = AppointmentStatus.CONFIRMED;
          createAppointmentDto.paymentMethod = 'gift_card'; // Prevent card logic
        }
      }
    }

    // Set status to pending_payment if card is chosen and still has payable amount
    if (createAppointmentDto.paymentMethod === 'card' && payableAmount > 0) {
      appointmentData.status = AppointmentStatus.PENDING_PAYMENT;
    } else if (!appointmentData.status) {
      let isStaffBooking = false;
      if (createAppointmentDto.bookedById) {
        const booker = await this.usersRepository.findOne({ where: { id: createAppointmentDto.bookedById } });
        if (booker && [UserRole.SALESPERSON, UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.CLINIC_OWNER, UserRole.MANAGER, UserRole.SECRETARIAT].includes(booker.role as UserRole)) {
          isStaffBooking = true;
        }
      } else if (createAppointmentDto.appointmentSource === 'clinic_own') {
        isStaffBooking = true;
      }

      if (isStaffBooking) {
        appointmentData.status = AppointmentStatus.CONFIRMED;
      }
    }

    // Booked by anyone other than the customer herself (salesperson, admin, manager, clinic
    // owner, doctor, secretary): the appointment is CONFIRMED from the start. PENDING is only
    // for a booking the customer makes online; whatever the form sent does not change that.
    const bookedByStaff = [
      UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.SALESPERSON,
      UserRole.CLINIC_OWNER, UserRole.DOCTOR, UserRole.SECRETARIAT,
    ].map((r) => String(r).toLowerCase()).includes(String(actor?.role || '').toLowerCase());
    if (bookedByStaff && (!appointmentData.status || appointmentData.status === AppointmentStatus.PENDING)) {
      appointmentData.status = AppointmentStatus.CONFIRMED;
    }

    const appointment: Appointment = this.appointmentsRepository.create(appointmentData);

    // Default status in entity is CONFIRMED, no need to manually set to PENDING

    console.log('📝 [BookingsService] Saving appointment to database...');
    const savedAppointment: Appointment = await this.appointmentsRepository.save(appointment);
    console.log('✅ [BookingsService] Appointment saved:', { id: savedAppointment.id });

    // Single-use Gift Card Invalidation
    if (validGiftCard) {
      // Atomic claim: only succeeds while the card is still active. Two parallel bookings with
      // the same code both pass validateGiftCard(), but only one can flip isActive here, so the
      // card cannot be spent twice.
      const claim = await this.appointmentsRepository.manager
        .createQueryBuilder()
        .update('GiftCard')
        .set({
          isActive: false,
          balance: 0,
          redeemedByUserId: clientId,
          redeemedAt: new Date(),
          redeemedAppointmentId: savedAppointment.id,
        })
        .where('id = :id AND "isActive" = true', { id: validGiftCard.id })
        .execute();
      if (!claim.affected) {
        await this.appointmentsRepository.delete(savedAppointment.id);
        throw new ConflictException('This gift card has already been used.');
      }
      console.log(`✅ [BookingsService] Gift Card ${validGiftCard.id} redeemed and marked as inactive.`);
    }

    // The confirmation-call CRM task is created by the CRM listener on 'appointment.created'
    // (TaskAutomationService.syncConfirmationTask): exactly one automatic task per booking.

    // Load full relations before emitting event for notifications
    const appointmentWithRelations = await this.findById(savedAppointment.id);
    const bookedTreatmentLabel = await this.getTreatmentLabel(appointmentWithRelations);

    // One notification event; recipients are decided in AppointmentNotificationsListener.
    // Sent only once the booking is final: a card booking whose payment order fails is deleted
    // again, and must not have announced itself to staff, the clinic and the client.
    const normalizedActorRole = String(actor?.role || '').toLowerCase();
    const isStaffActor = [
      UserRole.ADMIN,
      UserRole.SUPER_ADMIN,
      UserRole.MANAGER,
      UserRole.SALESPERSON,
      UserRole.CLINIC_OWNER,
      UserRole.DOCTOR,
      UserRole.SECRETARIAT,
    ].map((r) => r.toLowerCase()).includes(normalizedActorRole);

    const notifyCreated = () => {
      this.eventEmitter.emit(APPOINTMENT_NOTIFY_EVENT, {
        kind: 'created',
        appointmentId: savedAppointment.id,
        actorId: appointmentWithRelations.bookedById || appointmentWithRelations.clientId,
      });

      // Account "Set your password" invitation email:
      // - Staff bookings: ONLY if "Send Invitation to Customer" (`sendInvitation: true`) was explicitly checked.
      // - Online customer self-booking: ONLY if account still needs setup.
      // - NEVER sent when `disableNotifications` is true, email is missing/noemail, or already sent once.
      const shouldSendInvitation = isStaffActor
        ? Boolean((createAppointmentDto as any).sendInvitation)
        : Boolean(userExists?.accountSetupPending);

      if (
        shouldSendInvitation &&
        !appointmentWithRelations.disableNotifications &&
        userExists?.id &&
        userExists?.email &&
        !isPlaceholderEmail(userExists.email) &&
        !(userExists as any).invitationSentAt
      ) {
        this.eventEmitter.emit(USER_CREATED_BY_STAFF_EVENT, {
          userId: userExists.id,
          explicitlyRequested: true,
          appointmentDate: athensDate(appointmentWithRelations.startTime),
          clinicName: appointmentWithRelations.clinic?.name || '',
          clinicPhone: appointmentWithRelations.clinic?.phone || '',
          disableNotifications: Boolean(appointmentWithRelations.disableNotifications),
        });
      }
    };

      // If card payment, generate Viva Wallet redirect URL
      // If gift card covered the whole amount, payableAmount is 0 and paymentMethod was changed to 'gift_card' above.
      if (createAppointmentDto.paymentMethod === 'card') {
        const clientName = appointmentWithRelations.client
          ? `${appointmentWithRelations.client.firstName} ${appointmentWithRelations.client.lastName}`
          : (createAppointmentDto.clientDetails?.fullName || 'Guest');

        const amount = payableAmount; // Use the dynamically calculated payableAmount
        const customerEmail = appointmentWithRelations.client?.email || createAppointmentDto.clientDetails?.email || '';
        const customerPhone = appointmentWithRelations.client?.phone || createAppointmentDto.clientDetails?.phone || '';

        // DEMO MODE: If Viva credentials not configured yet, use a test redirect
        const vivaClientId = process.env.VIVA_CLIENT_ID;
        const vivaMerchantId = process.env.VIVA_MERCHANT_ID;
        const vivaApiKey = process.env.VIVA_API_KEY;

        const hasOAuth = vivaClientId && vivaClientId !== 'your-viva-client-id';
        const hasBasicAuth = vivaMerchantId && vivaApiKey && vivaMerchantId !== 'your-viva-merchant-id';

        if (!hasOAuth && !hasBasicAuth) {
          // Never auto-confirm an unpaid card booking in production because credentials are missing.
          if (process.env.NODE_ENV === 'production') {
            await this.releaseGiftCardClaim(savedAppointment.id, validGiftCard);
            await this.appointmentsRepository.delete(savedAppointment.id);
            throw new BadRequestException('Card payments are temporarily unavailable. Please choose another payment method.');
          }
          console.warn('[Viva Wallet] ⚠️  DEMO MODE — No real credentials set. Using test redirect.');
          const frontendUrl = process.env.APP_FRONTEND_URL || 'http://localhost:5173';
          const demoRedirectUrl = `${frontendUrl}/payment/success?t=DEMO_TXN_${savedAppointment.id}&s=DEMO_ORDER&paid=true&appointmentId=${savedAppointment.id}`;
          // Mark appointment as confirmed in demo mode
          await this.appointmentsRepository.update(savedAppointment.id, {
            status: AppointmentStatus.CONFIRMED,
          });
          notifyCreated();
          return {
            ...appointmentWithRelations,
            redirectUrl: demoRedirectUrl,
            confirmationEmailExpected: await this.isConfirmationEmailExpected(appointmentWithRelations, AppointmentStatus.CONFIRMED),
          };
        }

        console.log(`[Viva Wallet] Creating payment order for appointment ${savedAppointment.id}, amount=${amount}`);
        console.log('💳 [BookingsService] Initiating Viva Wallet payment order...', { amount });

      try {
        const redirectUrl = await this.vivaWalletService.createPaymentOrder({
          amount,
          customerEmail,
          customerPhone,
          customerName: clientName,
          merchantTrns: savedAppointment.id,
        });

        console.log(`[Viva Wallet] Payment order created. Redirect URL: ${redirectUrl}`);
        notifyCreated();

        return {
          ...appointmentWithRelations,
          redirectUrl,
          confirmationEmailExpected: await this.isConfirmationEmailExpected(appointmentWithRelations),
        };
      } catch (err) {
        // Log the full error details so we can debug
        console.error('[Viva Wallet] Order creation FAILED:', err?.response?.data || err?.message || err);
        // Delete the saved appointment since payment setup failed, and give back the gift card
        // it had claimed so the client does not lose it.
        await this.releaseGiftCardClaim(savedAppointment.id, validGiftCard);
        await this.appointmentsRepository.delete(savedAppointment.id);
        throw new BadRequestException(
          `Payment setup failed: ${err?.message || 'Could not connect to Viva Wallet. Please verify VIVA_CLIENT_ID and VIVA_CLIENT_SECRET in .env'}`
        );
      }
    }


    notifyCreated();

    // Emit event for notifications with full relations (safe try/catch)
    try {
      this.eventEmitter.emit('appointment.created', appointmentWithRelations);
    } catch (eventErr: any) {
      console.warn('⚠️ [BookingsService] Non-blocking event emission error:', eventErr?.message || eventErr);
    }

    // Tells the booking confirmation page whether a confirmation email is really on its way
    // (set on the entity itself so callers keep receiving the Appointment instance).
    (appointmentWithRelations as any).confirmationEmailExpected =
      await this.isConfirmationEmailExpected(appointmentWithRelations);

    return appointmentWithRelations;
  }

  /**
   * True only when the client will really be emailed about this new booking. Mirrors what
   * AppointmentNotificationsListener ('created') and NotificationsService do after the response
   * has gone out: nothing is sent when notifications are disabled for the appointment / client
   * (incl. Fresha imports), there is no real client account, the address is missing, a
   * placeholder (noemail), bounced or suppressed, or the EMAIL template of the trigger
   * (APPOINTMENT_CONFIRMED for a confirmed booking, otherwise APPOINTMENT_BOOKED) is inactive.
   * Read-only; any failure counts as "no email" so the page never promises one wrongly.
   */
  private async isConfirmationEmailExpected(
    appointment: Appointment,
    status: AppointmentStatus | string = appointment?.status,
  ): Promise<boolean> {
    try {
      if (!appointment?.clientId || appointment.clientId === '00000000-0000-0000-0000-000000000000' || !appointment.client) return false;
      if ((appointment as any).disableNotifications === true) return false;
      if (this.isFreshaImportedNotes(appointment.notes)) return false;
      if ((appointment.client as any)?.profile?.disableNotifications === true) return false;
      if (isPlaceholderEmail(appointment.client.email)) return false;
      const trigger = String(status).toUpperCase() === AppointmentStatus.CONFIRMED
        ? NotificationTrigger.APPOINTMENT_CONFIRMED
        : NotificationTrigger.APPOINTMENT_BOOKED;
      return await this.notificationsService.isTriggerEmailDeliverable(trigger, appointment.clientId);
    } catch {
      return false;
    }
  }

  async findById(id: string): Promise<Appointment> {
    const appointment = await this.appointmentsRepository.findOne({
      where: { id },
      relations: ['clinic', 'service', 'service.treatment', 'provider', 'client', 'bookedBy', 'executedBy', 'representative'],
    });

    if (!appointment) {
      throw new NotFoundException('Appointment not found');
    }

    return appointment;
  }

  // Helper method to format appointment display name
  formatAppointmentDisplayName(appointment: Appointment): string {
    const serviceName = appointment.service?.treatment?.name || 'Appointment';
    const isDoc = appointment.provider && String(appointment.provider.role || '').toLowerCase() === UserRole.DOCTOR;
    const providerName = isDoc
      ? `${appointment.provider.firstName || ''} ${appointment.provider.lastName || ''}`.trim()
      : '';
    return providerName ? `${serviceName} with ${providerName}` : serviceName;
  }

  // Undo a gift card claim made by an appointment that is being rolled back.
  private async releaseGiftCardClaim(appointmentId: string, giftCard: { id: string; balance: number } | null): Promise<void> {
    if (!giftCard) return;
    await this.appointmentsRepository.manager
      .createQueryBuilder()
      .update('GiftCard')
      .set({
        isActive: true,
        balance: giftCard.balance,
        redeemedByUserId: null,
        redeemedAt: null,
        redeemedAppointmentId: null,
      })
      .where('id = :id AND "redeemedAppointmentId" = :appointmentId', { id: giftCard.id, appointmentId })
      .execute();
  }

  // Generate a Viva Wallet payment URL for an existing pending_payment appointment
  async generateVivaPaymentUrl(appointment: Appointment): Promise<string | null> {
    const clientName = appointment.client
      ? `${appointment.client.firstName} ${appointment.client.lastName}`
      : (appointment.clientDetails?.fullName || 'Guest');
    const customerEmail = appointment.client?.email || appointment.clientDetails?.email || '';
    const customerPhone = appointment.client?.phone || appointment.clientDetails?.phone || '';

    // Charge the true outstanding balance: the full total (which already accounts for any
    // additional services) minus what was already paid and any gift-card redemption — not just
    // the base service price, otherwise clients underpay for multi-service appointments.
    const basePrice = Number(appointment.service?.price || 0);
    const total = appointment.totalAmount != null ? Number(appointment.totalAmount) : basePrice;
    const alreadyPaid = Number(appointment.amountPaid || 0);
    const giftCardRedeemed = Number((appointment as any).giftCardAmountRedeemed || 0);
    const amount = Math.max(0, total - alreadyPaid - giftCardRedeemed);

    return this.vivaWalletService.createPaymentOrder({
      amount,
      customerEmail,
      customerPhone,
      customerName: clientName,
      merchantTrns: appointment.id,
    });
  }

  isAppointmentCompleted(appointment: Appointment | any): boolean {
    if (!appointment) return false;
    const status = String(appointment.status || '').toUpperCase();
    return (
      status === AppointmentStatus.COMPLETED ||
      status === AppointmentStatus.EXECUTED ||
      status === 'COMPLETED' ||
      status === 'EXECUTED'
    );
  }

  // ─── Shared booking rules (create, edit and reschedule use the SAME checks) ─────────────

  static readonly ACTIVE_STATUSES: AppointmentStatus[] = [
    AppointmentStatus.CONFIRMED,
    AppointmentStatus.PENDING,
    AppointmentStatus.PENDING_PAYMENT,
    AppointmentStatus.ARRIVED,
    AppointmentStatus.IN_PROGRESS,
  ];

  /** Statuses (and payments) that may only be recorded once the appointment has started. */
  static readonly STARTED_ONLY_STATUSES: AppointmentStatus[] = [
    AppointmentStatus.ARRIVED,
    AppointmentStatus.IN_PROGRESS,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.EXECUTED,
    AppointmentStatus.NO_SHOW,
  ];

  static readonly SLOT_UNAVAILABLE_MESSAGE = 'This time is not available';

  isAdminRole(role?: string | null): boolean {
    const r = String(role || '').toLowerCase();
    return r === String(UserRole.ADMIN).toLowerCase() || r === String(UserRole.SUPER_ADMIN).toLowerCase();
  }

  /** Clinic accounts (owner, doctor, secretariat) only work on their own clinic(s). */
  isClinicAccountRole(role?: string | null): boolean {
    const r = String(role || '').toLowerCase();
    return r === UserRole.CLINIC_OWNER || r === UserRole.DOCTOR || r === UserRole.SECRETARIAT;
  }

  /**
   * Clinic ids a clinic account works for: its assigned clinic, clinics it owns, and (for owners)
   * co-owned clinics from clinic_ownership. Same rule as ClinicPatientsService.resolveClinicIds.
   */
  async clinicIdsForAccount(userId: string, role?: string | null): Promise<string[]> {
    const user = await this.usersRepository.findOne({ where: { id: userId }, relations: ['ownedClinics'] });
    if (!user) return [];
    const ids = new Set<string>((user.ownedClinics || []).map(c => String(c.id)));
    if (user.assignedClinicId) ids.add(String(user.assignedClinicId));
    const normalizedRole = String(role || user.role || '').toLowerCase();
    if (normalizedRole === UserRole.CLINIC_OWNER) {
      const rows: { clinicId: string }[] = await this.usersRepository.manager.query(
        'SELECT "clinicId" FROM clinic_ownership WHERE "ownerUserId" = $1',
        [userId],
      );
      rows.forEach(r => ids.add(String(r.clinicId)));
    }
    if (normalizedRole === UserRole.SECRETARIAT) {
      const accessRows: { clinicId: string }[] = await this.usersRepository.manager.query(
        'SELECT "clinicId" FROM agent_clinic_access WHERE "agentUserId" = $1',
        [userId],
      );
      accessRows.forEach(r => ids.add(String(r.clinicId)));
    }
    return [...ids];
  }

  /** Throws unless a clinic account works for this clinic. Other roles are not limited here. */
  async assertClinicAccountCanUseClinic(userId: string, role: string, clinicId?: string | null): Promise<void> {
    if (!this.isClinicAccountRole(role)) return;
    const clinicIds = await this.clinicIdsForAccount(userId, role);
    if (!clinicId || !clinicIds.includes(String(clinicId))) {
      throw new ForbiddenException('You do not have access to this clinic');
    }
  }

  /**
   * Normalizes any status input ('completed', 'Completed', ' COMPLETED ') to the canonical
   * upper-case enum value. Unknown values are rejected so nothing but the enum is ever stored.
   */
  normalizeStatus(input: any): AppointmentStatus {
    const value = String(input ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    const match = (Object.values(AppointmentStatus) as string[]).find(v => v === value);
    if (!match) {
      throw new BadRequestException(`Invalid appointment status: ${input}`);
    }
    return match as AppointmentStatus;
  }

  /** Arrived / no-show / completed / payments are only possible from the appointment start time. */
  assertAppointmentStarted(appointment: Pick<Appointment, 'startTime'>, action = 'This action'): void {
    if (appointment?.startTime && new Date(appointment.startTime).getTime() > Date.now()) {
      throw new BadRequestException(`${action} is only possible from the appointment start time.`);
    }
  }

  /** Sum of the durations (minutes) of the primary + additional services. 0 when unknown. */
  async computeServicesDuration(serviceIds: string[]): Promise<number> {
    const ids = Array.from(new Set((serviceIds || []).filter(id => !!id && UUID_REGEX.test(id))));
    if (ids.length === 0) return 0;
    const services = await this.servicesRepository.find({ where: { id: In(ids) } });
    return services.reduce((sum, s) => sum + (Number((s as any).durationMinutes) || 0), 0);
  }

  /** Sum of the prices of the primary + additional services. */
  async computeServicesPrice(serviceIds: string[]): Promise<number> {
    const ids = Array.from(new Set((serviceIds || []).filter(id => !!id && UUID_REGEX.test(id))));
    if (ids.length === 0) return 0;
    const services = await this.servicesRepository.find({ where: { id: In(ids) } });
    return services.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  }

  /** All treatment names of an appointment (primary first), e.g. "Mesotherapy + Skin Booster". */
  async getTreatmentNames(appointment: Appointment): Promise<string[]> {
    const names: string[] = [];
    const primary = appointment?.service?.treatment?.name || (appointment?.service as any)?.name;
    if (primary) names.push(primary);
    const extraIds = (appointment?.additionalServiceIds || []).filter(id => !!id && UUID_REGEX.test(id) && id !== appointment.serviceId);
    if (extraIds.length > 0) {
      try {
        const extra = await this.servicesRepository.find({ where: { id: In(extraIds) }, relations: ['treatment'] });
        for (const id of extraIds) {
          const svc: any = extra.find(e => e.id === id);
          const name = svc?.treatment?.name || svc?.name;
          if (name) names.push(name);
        }
      } catch {
        // Display only, never fail the caller.
      }
    }
    return names;
  }

  async getTreatmentLabel(appointment: Appointment): Promise<string> {
    const names = await this.getTreatmentNames(appointment);
    return names.length > 0 ? names.join(' + ') : 'Treatment';
  }

  /**
   * Validates a (new) time window for an appointment. Used by create, edit and reschedule:
   *  - start must be before end;
   *  - not in the past (only ADMIN / SUPER_ADMIN may enter an appointment at a past time);
   *  - the clinic must be open that day (clinic time, Europe/Athens by default) and the
   *    appointment must start at or after opening and END by closing time;
   *  - no overlap with a blocked slot (clinic-wide, or for the provider / representative);
   *  - no overlap with another active appointment (same provider, or clinic-wide when no
   *    provider is assigned).
   * Conflict errors never reveal another patient's details.
   */
  async assertSlotBookable(params: {
    clinicId: string;
    providerId?: string | null;
    representativeId?: string | null;
    startTime: Date;
    endTime: Date;
    excludeAppointmentId?: string | null;
    actorRole?: string | null;
    skipAppointmentConflicts?: boolean;
    allowPast?: boolean;
  }): Promise<void> {
    const { clinicId, providerId, representativeId, excludeAppointmentId, actorRole } = params;
    const start = new Date(params.startTime);
    const end = new Date(params.endTime);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new BadRequestException('Invalid date provided');
    }
    if (end.getTime() <= start.getTime()) {
      throw new BadRequestException('The appointment end time must be after its start time.');
    }

    // Past times: admins only (1-minute grace for clock drift), unless editing/settling an already-past visit.
    if (!params.allowPast && start.getTime() < Date.now() - 60 * 1000 && !this.isAdminRole(actorRole)) {
      throw new BadRequestException('Appointments cannot be booked in the past.');
    }

    const clinic: any = await this.appointmentsRepository.manager.getRepository(Clinic).findOne({ where: { id: clinicId } });
    if (!clinic) {
      throw new NotFoundException('Clinic not found');
    }

    // Business hours in the clinic's timezone (Europe/Athens by default).
    const tz = clinic.timezone && String(clinic.timezone).trim() ? clinic.timezone : 'Europe/Athens';
    const hours = clinic.businessHours;
    if (hours && typeof hours === 'object' && Object.keys(hours).length > 0) {
      const dayName = formatInTimeZone(start, tz, 'EEEE').toLowerCase();
      const day = hours[dayName];
      if (!day || day.isOpen === false || !day.open || !day.close) {
        throw new BadRequestException('The clinic is closed on the selected day.');
      }
      const pad = (v: string) => {
        const [h, m] = String(v).split(':');
        return `${String(h || '0').padStart(2, '0')}:${String(m || '0').padStart(2, '0')}`;
      };
      const startDay = formatInTimeZone(start, tz, 'yyyy-MM-dd');
      const endDay = formatInTimeZone(end, tz, 'yyyy-MM-dd');
      const startHm = formatInTimeZone(start, tz, 'HH:mm');
      const endHm = formatInTimeZone(end, tz, 'HH:mm');
      if (startDay !== endDay || startHm < pad(day.open) || endHm > pad(day.close)) {
        throw new BadRequestException(`The appointment must be within opening hours (${pad(day.open)}-${pad(day.close)}) and end by closing time.`);
      }
    }

    // Blocked time. A block of this provider / representative, or one that closes the whole
    // clinic, always rejects. Any other block without a provider takes ONE treatment room.
    const maxRooms = Math.max(1, Number(clinic.treatmentRooms) || 1);
    const blockOwners = [providerId, representativeId].filter(Boolean).map(String);
    const personalBlocks = blockOwners.length > 0
      ? await this.blockedTimeSlotsRepository.createQueryBuilder('b')
          .where('b.clinicId = :clinicId', { clinicId })
          .andWhere('b.startTime < :end', { end })
          .andWhere('b.endTime > :start', { start })
          .andWhere('b.providerId IN (:...blockOwners)', { blockOwners })
          .getCount()
      : 0;
    if (personalBlocks > 0) {
      throw new ConflictException(BookingsService.SLOT_UNAVAILABLE_MESSAGE);
    }
    const roomBlocks = await this.roomBlocksIn(clinicId, start, end);
    if (roomBlocks.wholeClinic || peakRoomsInUse(roomBlocks.blocks, start, end) >= maxRooms) {
      throw new ConflictException(BookingsService.SLOT_UNAVAILABLE_MESSAGE);
    }

    if (params.skipAppointmentConflicts) return;

    // Overlapping active appointments respecting clinic.treatmentRooms capacity.
    const aptQb = this.appointmentsRepository.createQueryBuilder('apt')
      .select(['apt.id', 'apt.providerId', 'apt.startTime', 'apt.endTime'])
      .where('apt.clinicId = :clinicId', { clinicId })
      .andWhere('apt.status IN (:...statuses)', { statuses: BookingsService.ACTIVE_STATUSES })
      .andWhere('apt.startTime < :end', { end })
      .andWhere('apt.endTime > :start', { start });
    if (excludeAppointmentId) {
      aptQb.andWhere('apt.id != :excludeId', { excludeId: excludeAppointmentId });
    }
    const overlappingApts = await aptQb.getMany();
    if (providerId && overlappingApts.some(a => a.providerId && String(a.providerId) === String(providerId))) {
      throw new ConflictException(BookingsService.SLOT_UNAVAILABLE_MESSAGE);
    }
    // Busiest moment inside the slot (two visits one after the other need one room, not two).
    if (peakRoomsInUse([...overlappingApts, ...roomBlocks.blocks], start, end) >= maxRooms) {
      throw new ConflictException(BookingsService.SLOT_UNAVAILABLE_MESSAGE);
    }
  }

  /**
   * Blocked slots without a provider overlapping [start, end): each takes one treatment room
   * for its own time; one marked wholeClinic closes every room.
   */
  async roomBlocksIn(clinicId: string, start: Date, end: Date): Promise<{ wholeClinic: boolean; blocks: BlockedTimeSlot[] }> {
    const blocks = await this.blockedTimeSlotsRepository.createQueryBuilder('b')
      .select(['b.id', 'b.wholeClinic', 'b.startTime', 'b.endTime'])
      .where('b.clinicId = :clinicId', { clinicId })
      .andWhere('b.providerId IS NULL')
      .andWhere('b.startTime < :end', { end })
      .andWhere('b.endTime > :start', { start })
      .getMany();
    return { wholeClinic: blocks.some(b => b.wholeClinic), blocks };
  }

  /** Rejects negative payments or payments larger than the open balance (total - paid). €0 is allowed. */
  private isSuperAdminRole(role?: string | null): boolean {
    return String(role || '').toUpperCase() === 'SUPER_ADMIN';
  }

  async assertWithinBalance(appointmentId: string, amount: number): Promise<void> {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new BadRequestException('The payment amount must be €0 or greater.');
    }
    const summary = await this.financialService.getAppointmentPaymentSummary(appointmentId);
    if (summary.total > 0 && amount - summary.balance > 0.009) {
      throw new BadRequestException(
        `Amount exceeds the open balance: Total €${summary.total.toFixed(2)} - Paid €${summary.paid.toFixed(2)} - Balance €${summary.balance.toFixed(2)}.`,
      );
    }
  }

  /** A cancellation less than 24 hours before the appointment start is a late cancellation. */
  isLateCancellation(appointment: Pick<Appointment, 'startTime'>, at: Date = new Date()): boolean {
    if (!appointment?.startTime) return false;
    const msBefore = new Date(appointment.startTime).getTime() - at.getTime();
    return msBefore < 24 * 60 * 60 * 1000;
  }

  /** Phone number customers must call for changes inside the 24-hour window. */
  static readonly CLIENT_CHANGE_PHONE = '6948880498';

  /**
   * Customers can cancel or reschedule on their own only up to 24 hours before the start.
   * Inside that window (or after the start) they have to call the office.
   */
  assertClientChangeAllowed(appointment: Pick<Appointment, 'startTime'>): void {
    if (this.isLateCancellation(appointment)) {
      throw new BadRequestException(
        `Για αλλαγές ή ακυρώσεις, παρακαλούμε καλέστε στο ${BookingsService.CLIENT_CHANGE_PHONE}. / For changes or cancellations, please call ${BookingsService.CLIENT_CHANGE_PHONE}.`,
      );
    }
  }

  /** Refunds every completed payment of an appointment (admin decision only). */
  async refundAppointmentPayments(appointmentId: string, userId?: string, notes?: string): Promise<number> {
    const summary = await this.financialService.getAppointmentPaymentSummary(appointmentId);
    let refunded = 0;
    for (const p of summary.payments) {
      if ((p.type === PaymentType.PAYMENT || p.type === PaymentType.DEPOSIT) && p.status === 'completed') {
        await this.financialService.refundPayment(p.id, notes, userId);
        refunded += Number(p.amount || 0);
      }
    }
    return refunded;
  }

  /**
   * A PAID appointment was cancelled. Payment state is left untouched (unless an admin chose
   * to refund); a domain event is emitted. The admins' "refund?" alert comes from the
   * notification listener.
   */
  async handlePaidAppointmentCancelled(
    appointment: Appointment,
    info: { amountPaid: number; refunded: boolean; cancelledById?: string; cancelledByRole?: string },
  ): Promise<void> {
    this.eventEmitter.emit('appointment.paid_cancelled', {
      appointment,
      appointmentId: appointment.id,
      clinicId: appointment.clinicId,
      clinicName: appointment.clinic?.name || null,
      amountPaid: info.amountPaid,
      currency: 'EUR',
      refunded: info.refunded,
      cancelledById: info.cancelledById || null,
      cancelledByRole: info.cancelledByRole || null,
      isLateCancellation: !!(appointment as any).isLateCancellation,
    });

    // The "refund?" alert itself is sent once by AppointmentNotificationsListener (kind 'cancelled' with paidAmount).
  }

  // Update whitelisted appointment detail fields (provider/time/service/price). Authorization
  // and field whitelisting are enforced by the controller; this replaces direct private-repo access.
  async updateAppointmentDetails(id: string, updateData: any, actor?: { id?: string; role?: string } | null): Promise<Appointment> {
    const appointment = await this.findById(id);
    // A completed (and paid) appointment is locked for everyone except the Super Admin, who may
    // still correct its date, time, treatment, amount and person responsible.
    const isCompletedCorrection = this.isAppointmentCompleted(appointment);
    if (isCompletedCorrection && !this.isSuperAdminRole(actor?.role)) {
      throw new BadRequestException('Completed appointments are locked and cannot be modified.');
    }

    const old = {
      clinicId: appointment.clinicId,
      clinicName: appointment.clinic?.name || null,
      providerId: appointment.providerId || null,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      serviceId: appointment.serviceId,
      additionalServiceIds: appointment.additionalServiceIds || [],
      totalAmount: Number(appointment.totalAmount || 0),
      representativeId: appointment.representativeId || null,
    };

    const next = {
      clinicId: updateData.clinicId !== undefined ? updateData.clinicId : old.clinicId,
      providerId: updateData.providerId !== undefined ? updateData.providerId : old.providerId,
      startTime: updateData.startTime ? new Date(updateData.startTime) : new Date(old.startTime),
      serviceId: updateData.serviceId !== undefined ? updateData.serviceId : old.serviceId,
      additionalServiceIds: (updateData.additionalServiceIds !== undefined ? updateData.additionalServiceIds : old.additionalServiceIds) || [],
      representativeId: updateData.representativeId !== undefined ? updateData.representativeId : old.representativeId,
    };
    if (!next.clinicId) throw new BadRequestException('clinicId is required');
    if (!next.serviceId) throw new BadRequestException('serviceId is required');
    next.additionalServiceIds = Array.from(new Set((next.additionalServiceIds as string[]).filter(sid => !!sid && sid !== next.serviceId)));

    const serviceIds = [next.serviceId, ...next.additionalServiceIds];
    const clinicChanged = String(next.clinicId) !== String(old.clinicId);
    // The old clinic's doctor does not move with the client to another clinic.
    if (clinicChanged && updateData.providerId === undefined) {
      next.providerId = null;
      updateData.providerId = null;
    }
    const servicesChanged =
      String(next.serviceId) !== String(old.serviceId) ||
      JSON.stringify([...next.additionalServiceIds].sort()) !== JSON.stringify([...old.additionalServiceIds].sort());

    // Treatments must belong to the (new) clinic.
    if (clinicChanged || servicesChanged) {
      const services = await this.servicesRepository.find({ where: { id: In(serviceIds) } });
      const foreign = services.some(s => String((s as any).clinicId) !== String(next.clinicId));
      if (services.length !== new Set(serviceIds).size || foreign) {
        throw new BadRequestException('The selected treatments are not offered by this clinic.');
      }
    }

    // Respect explicitly provided valid endTime across all roles.
    // Only fall back to service duration (when treatments changed) or existing duration
    // (when start moved without an explicit endTime).
    const oldStartMs = new Date(old.startTime).getTime();
    const wasAlreadyPast = oldStartMs < Date.now();
    // Compare startTime at minute precision so HH:mm UI editors never trigger false moves due to seconds/ms.
    const startMoved = Math.floor(next.startTime.getTime() / 60000) !== Math.floor(oldStartMs / 60000);
    const explicitEnd = this.parseValidEndTime(next.startTime, updateData.endTime);
    let nextEnd: Date;
    if (explicitEnd) {
      nextEnd = explicitEnd;
    } else if (!startMoved && !servicesChanged) {
      nextEnd = new Date(old.endTime);
    } else if (servicesChanged) {
      const totalDuration = await this.computeServicesDuration(serviceIds);
      nextEnd =
        totalDuration > 0
          ? new Date(next.startTime.getTime() + totalDuration * 60000)
          : new Date(next.startTime.getTime() + Math.max(60000, new Date(old.endTime).getTime() - oldStartMs));
    } else {
      nextEnd = new Date(next.startTime.getTime() + Math.max(60000, new Date(old.endTime).getTime() - oldStartMs));
    }

    if (nextEnd.getTime() <= next.startTime.getTime()) {
      throw new BadRequestException('The appointment end time must be after its start time.');
    }

    const timeChanged =
      startMoved ||
      Math.floor(nextEnd.getTime() / 60000) !== Math.floor(new Date(old.endTime).getTime() / 60000);
    const providerChanged = String(next.providerId || '') !== String(old.providerId || '');

    // Settling an existing past appointment in place (replacing treatments, adjusting duration/price/notes)
    // must be available for ALL user accounts without triggering past-booking or historical slot conflicts.
    const isSettlingPastInPlace = wasAlreadyPast && !startMoved && !clinicChanged;
    // A Super Admin correcting a completed visit records what really happened: no slot rules apply.
    if (!isCompletedCorrection && !isSettlingPastInPlace && (timeChanged || clinicChanged || providerChanged)) {
      await this.assertSlotBookable({
        clinicId: next.clinicId,
        providerId: next.providerId,
        representativeId: next.representativeId,
        startTime: next.startTime,
        endTime: nextEnd,
        excludeAppointmentId: id,
        actorRole: actor?.role,
        allowPast: wasAlreadyPast && !startMoved,
      });
    }

    // A lower price is fine, but never below what the client has already paid: that money would
    // otherwise sit on the appointment with no price to belong to (a refund is the way to give it back).
    if (updateData.totalAmount !== undefined && Number(updateData.totalAmount) < old.totalAmount) {
      const summary = await this.financialService.getAppointmentPaymentSummary(id);
      const alreadyPaid = Math.round((Number(summary.paid || 0) + Number(summary.giftCardRedeemed || 0)) * 100) / 100;
      if (Number(updateData.totalAmount) < alreadyPaid - 0.005) {
        throw new BadRequestException(
          `Η τιμή δεν μπορεί να είναι μικρότερη από το ποσό που έχει ήδη πληρωθεί (€${alreadyPaid.toFixed(2)}). / The price cannot be lower than the amount already paid (€${alreadyPaid.toFixed(2)}).`,
        );
      }
    }

    const payload: any = { ...updateData };
    payload.startTime = next.startTime;
    payload.endTime = nextEnd;
    if (updateData.additionalServiceIds !== undefined || servicesChanged) payload.additionalServiceIds = next.additionalServiceIds;

    // Price follows the treatments/clinic: recalculate unless an explicit price was sent.
    if ((clinicChanged || servicesChanged) && updateData.totalAmount === undefined) {
      payload.totalAmount = await this.computeServicesPrice(serviceIds);
    }

    await this.appointmentsRepository.update(id, payload);
    const updated = await this.findById(id);

    const changes = {
      appointmentId: id,
      updatedById: actor?.id || null,
      updatedByRole: actor?.role || null,
      oldClinicId: old.clinicId,
      oldClinicName: old.clinicName,
      newClinicId: updated.clinicId,
      newClinicName: updated.clinic?.name || null,
      oldStartTime: old.startTime,
      oldEndTime: old.endTime,
      newStartTime: updated.startTime,
      newEndTime: updated.endTime,
      oldServiceIds: [old.serviceId, ...old.additionalServiceIds],
      newServiceIds: [updated.serviceId, ...(updated.additionalServiceIds || [])],
      oldProviderId: old.providerId,
      newProviderId: updated.providerId || null,
      oldTotalAmount: old.totalAmount,
      newTotalAmount: Number(updated.totalAmount || 0),
      oldRepresentativeId: old.representativeId,
      newRepresentativeId: updated.representativeId || null,
      clinicChanged,
      timeChanged,
      servicesChanged,
      providerChanged,
    };

    // Domain events with the full before/after diff (user-facing notifications go through the
    // single APPOINTMENT_NOTIFY_EVENT below):
    //  - appointment.updated: every edit.
    //  - appointment.clinic_changed: the client moved to another clinic.
    //  - appointment.rescheduled: time moved (calendar sync and confirmation task follow it).
    if (clinicChanged || timeChanged || servicesChanged || providerChanged || changes.oldRepresentativeId !== changes.newRepresentativeId) {
      this.eventEmitter.emit('appointment.updated', { appointment: updated, changes });
    }
    if (clinicChanged) {
      this.eventEmitter.emit('appointment.clinic_changed', { appointment: updated, changes });
    }
    if (timeChanged && !isCompletedCorrection) {
      this.eventEmitter.emit('appointment.rescheduled', {
        appointment: updated,
        oldStartTime: old.startTime,
        newStartTime: updated.startTime,
        oldClinicId: old.clinicId,
        newClinicId: updated.clinicId,
        changes,
      });
    }
    if (clinicChanged || timeChanged || providerChanged) {
      this.eventEmitter.emit('appointment.calendar.dirty', { appointmentId: id, previousClinicId: clinicChanged ? old.clinicId : undefined });
    }

    // A correction of a completed visit is bookkeeping: nobody is notified about it.
    if (isCompletedCorrection) return updated;

    // One notification event; recipients are decided in AppointmentNotificationsListener.
    this.eventEmitter.emit(APPOINTMENT_NOTIFY_EVENT, {
      kind: 'changed',
      appointmentId: id,
      actorId: actor?.id,
      previous: {
        startTime: old.startTime,
        clinicId: old.clinicId,
        serviceId: old.serviceId,
        additionalServiceIds: old.additionalServiceIds,
        providerId: old.providerId,
        bookedById: appointment.bookedById,
        representativeId: old.representativeId,
      },
    });

    return updated;
  }

  /** Maps a status change to the single appointment notification event. */
  private emitStatusNotification(appointmentId: string, status: AppointmentStatus, actorId?: string, paidAmount?: number) {
    const s = String(status).toUpperCase();
    const kind =
      s === AppointmentStatus.CANCELLED ? 'cancelled' :
      s === AppointmentStatus.CONFIRMED ? 'confirmed' :
      s === AppointmentStatus.NO_SHOW ? 'no_show' :
      (s === AppointmentStatus.COMPLETED || s === AppointmentStatus.EXECUTED) ? 'completed' :
      null;
    if (!kind) return;
    this.eventEmitter.emit(APPOINTMENT_NOTIFY_EVENT, { kind, appointmentId, actorId, paidAmount });
  }

  async updateStatus(
    id: string,
    rawStatus: AppointmentStatus | string,
    data?: any,
    userId?: string,
    actor?: { role?: string } | null,
  ): Promise<Appointment> {
    const status = this.normalizeStatus(rawStatus);
    const appointment = await this.findById(id);
    const oldStatus = appointment.status;

    if (this.isAppointmentCompleted(appointment)) {
      throw new BadRequestException('Completed appointments are locked and cannot be modified.');
    }

    // Completed / no-show / arrived only from the appointment start time.
    if (BookingsService.STARTED_ONLY_STATUSES.includes(status)) {
      this.assertAppointmentStarted(appointment, `Marking the appointment as ${status}`);
    }

    const updateData: any = { status };
    let paidCancellation: { amountPaid: number; refunded: boolean } | null = null;

    if (status === AppointmentStatus.COMPLETED || status === AppointmentStatus.EXECUTED) {
      updateData.completedAt = new Date();
      updateData.executedAt = new Date();
      updateData.serviceExecuted = true;
      if (userId) {
        updateData.executedById = userId;
      }
      if (data?.treatmentDetails) {
        updateData.treatmentDetails = data.treatmentDetails;
      }
      const resolvedTotal = data?.totalAmount !== undefined
        ? Number(data.totalAmount)
        : Number(appointment.totalAmount || appointment.service?.price || 0);

      if (data?.totalAmount !== undefined) {
        updateData.totalAmount = data.totalAmount;
      } else if (!appointment.totalAmount && resolvedTotal > 0) {
        updateData.totalAmount = resolvedTotal;
      }

      if (data?.paymentMethod) {
        updateData.paymentMethod = data.paymentMethod;
      }
      if (data?.additionalServiceIds) {
        updateData.additionalServiceIds = data.additionalServiceIds;
      }
      if (data?.notes && data.notes.trim()) {
        const newNote = data.notes.trim();
        updateData.notes = appointment.notes && !appointment.notes.includes(newNote)
          ? `${appointment.notes}\n${newNote}`
          : (appointment.notes || newNote);
      }

      // Payments: `amountPaid` is the total the client has paid for this visit (including €0).
      // Only the part not yet in the ledger is recorded as a NEW payment; earlier (partial)
      // payments are never overwritten, so every payment keeps its own amount and method.
      const hasExplicitPaid = data?.amountPaid !== undefined && data?.amountPaid !== null;
      const targetPaid = hasExplicitPaid ? Number(data.amountPaid) : 0;
      if (hasExplicitPaid && Number.isFinite(targetPaid) && targetPaid >= 0) {
        try {
          const summary = await this.financialService.getAppointmentPaymentSummary(appointment.id);
          const toRecord = Math.round((targetPaid - summary.paid - summary.giftCardRedeemed) * 100) / 100;
          const isZeroSettlement = targetPaid === 0 && summary.paid === 0 && summary.giftCardRedeemed === 0 && !summary.isFullyPaid;
          if (toRecord > 0 || isZeroSettlement) {
            const recordAmount = toRecord > 0 ? toRecord : 0;
            await this.financialService.recordPayment({
              appointmentId: appointment.id,
              clinicId: appointment.clinicId,
              clientId: appointment.clientId,
              providerId: appointment.providerId,
              amount: recordAmount,
              method: (data?.paymentMethod || appointment.paymentMethod || 'cash').toLowerCase() as any,
              type: PaymentType.PAYMENT,
              notes: data?.notes || `Payment recorded at completion of appointment ${appointment.id}`,
              recordedById: userId,
            });

            this.eventEmitter.emit('appointment.paid', {
              appointment: await this.findById(appointment.id).catch(() => appointment),
              amountPaid: recordAmount,
              paymentMethod: data?.paymentMethod || appointment.paymentMethod || 'cash',
              markedById: userId,
            });
          }
        } catch (payErr) {
          console.error('[BookingsService] Failed to record payment on completion:', payErr.message);
        }
      }
    } else if (status === AppointmentStatus.CANCELLED) {
      updateData.cancelledAt = new Date();
      updateData.cancelledById = userId;
      updateData.isLateCancellation = this.isLateCancellation(appointment);
      // Reason shown to the client (QA Y33). ONLY an explicitly entered reason: the notes are
      // internal and are never copied into it.
      const reason = String(data?.reason ?? data?.cancellationReason ?? '').trim();
      if (reason) updateData.cancellationReason = reason.slice(0, 1000);

      // Payment state is NOT changed by a cancellation. Only an ADMIN may refund, explicitly.
      const amountPaid = Number(appointment?.amountPaid || 0);
      if (amountPaid > 0) {
        const wantsRefund = data?.refund === true || data?.refund === 'true';
        if (wantsRefund && !this.isAdminRole(actor?.role)) {
          throw new ForbiddenException('Only an admin can refund a paid appointment.');
        }
        // The refund itself is written only after the cancellation is saved (below)
        paidCancellation = { amountPaid, refunded: wantsRefund };
      }

      // Release any active hold for this time slot immediately
      try {
        await this.holdsRepository.delete({
          clinicId: appointment.clinicId,
          startTime: appointment.startTime,
        });
      } catch (holdErr) {
        console.error('[BookingsService] Failed to clear hold on cancel:', holdErr?.message);
      }
    } else if (status === AppointmentStatus.NO_SHOW) {
      updateData.noShowMarkedAt = new Date();
      updateData.noShowMarkedById = userId;
      // Amounts are kept: the price stays for history and amountPaid stays ledger-derived
      // (revenue comes from payments only).
    }

    await this.appointmentsRepository.update(id, updateData);

    if (paidCancellation?.refunded) {
      await this.refundAppointmentPayments(id, userId, 'Refund on cancellation (admin decision)');
    }

    const updatedAppointment = await this.findById(id);

    if (paidCancellation) {
      await this.handlePaidAppointmentCancelled(updatedAppointment, {
        amountPaid: paidCancellation.amountPaid,
        refunded: paidCancellation.refunded,
        cancelledById: userId,
        cancelledByRole: actor?.role,
      });
    }

    // Trigger Notification if status actually changed
    if (status !== oldStatus) {
      this.emitStatusNotification(id, status, userId, Number(appointment.amountPaid || 0));

      // Emit events for status changes
      this.eventEmitter.emit('appointment.status.changed', {
        appointment: updatedAppointment,
        oldStatus: oldStatus,
        newStatus: status,
      });

      // Audit log for status changes (Done/Canceled/No-show)
      if ([AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW].includes(status as any)) {
        this.eventEmitter.emit('audit.log', {
          userId,
          action: 'APPOINTMENT_STATUS_CHANGE',
          resource: 'appointments',
          resourceId: id,
          changes: { before: { status: oldStatus }, after: { status } },
          data: {
            appointmentId: id,
            clientId: appointment.clientId,
            clinicId: appointment.clinicId,
            clientName: appointment.client ? `${appointment.client.firstName} ${appointment.client.lastName}` : 'Guest',
            therapyName: appointment.service?.treatment?.name || 'Treatment'
          },
        });
      }
    }

    return updatedAppointment;
  }

  async reschedule(
    id: string,
    newStartTime: Date,
    newEndTime: Date,
    notes?: string,
    isClientReschedule: boolean = false,
    actor?: { id?: string; role?: string } | null,
  ): Promise<Appointment> {
    let appointment = await this.findById(id);
    // Only the Super Admin may move a completed appointment (correction of the recorded date/time).
    const isCompletedCorrection = this.isAppointmentCompleted(appointment);
    if (isCompletedCorrection && (isClientReschedule || !this.isSuperAdminRole(actor?.role))) {
      throw new BadRequestException('Completed appointments are locked and cannot be rescheduled.');
    }

    // Respect explicitly provided valid newEndTime; fall back to existing or service duration only when missing/invalid.
    const explicitRescheduleEnd = this.parseValidEndTime(newStartTime, newEndTime);
    if (explicitRescheduleEnd) {
      newEndTime = explicitRescheduleEnd;
    } else {
      const durationMinutes = await this.computeServicesDuration([appointment.serviceId, ...(appointment.additionalServiceIds || [])]);
      const fallbackMs = durationMinutes > 0
        ? durationMinutes * 60000
        : Math.max(60000, new Date(appointment.endTime).getTime() - new Date(appointment.startTime).getTime());
      newEndTime = new Date(newStartTime.getTime() + fallbackMs);
    }

    // Same checks as on create (not for a Super Admin correcting a completed visit).
    if (!isCompletedCorrection) await this.assertSlotBookable({
      clinicId: appointment.clinicId,
      providerId: appointment.providerId,
      representativeId: appointment.representativeId,
      startTime: newStartTime,
      endTime: newEndTime,
      excludeAppointmentId: id,
      actorRole: actor?.role,
    });

    const oldStartTime = appointment.startTime;
    const oldEndTime = appointment.endTime;
    const oldStatus = appointment.status;
    const updatePayload: any = {
      startTime: newStartTime,
      endTime: newEndTime,
    };

    if (notes && notes.trim()) {
      updatePayload.rescheduleReason = notes.trim();
    }

    if (isClientReschedule) {
      updatePayload.status = AppointmentStatus.PENDING;
    }

    await this.appointmentsRepository.update(id, updatePayload);

    appointment = await this.findById(id);

    if (isCompletedCorrection) {
      this.eventEmitter.emit('appointment.calendar.dirty', { appointmentId: id });
      return appointment;
    }

    this.eventEmitter.emit(APPOINTMENT_NOTIFY_EVENT, {
      kind: 'changed',
      appointmentId: id,
      actorId: actor?.id,
      previous: { startTime: oldStartTime },
      isClientReschedule,
    });

    if (isClientReschedule && oldStatus !== AppointmentStatus.PENDING) {
      this.eventEmitter.emit('appointment.status.changed', {
        appointment,
        oldStatus,
        newStatus: AppointmentStatus.PENDING,
      });
    }

    this.eventEmitter.emit('appointment.rescheduled', {
      appointment,
      oldStartTime,
      oldEndTime,
      newStartTime: appointment.startTime,
      newEndTime: appointment.endTime,
      oldClinicId: appointment.clinicId,
      newClinicId: appointment.clinicId,
      reason: notes,
      isClientReschedule,
      rescheduledById: actor?.id || null,
    });

    return appointment;
  }

  async findUserAppointments(userId: string, role: string): Promise<Appointment[]> {
    const queryBuilder = this.appointmentsRepository.createQueryBuilder('appointment')
      .leftJoinAndSelect('appointment.clinic', 'clinic')
      .leftJoinAndSelect('appointment.service', 'service')
      .leftJoinAndSelect('service.treatment', 'treatment')
      .leftJoinAndSelect('appointment.provider', 'provider')
      .leftJoinAndSelect('appointment.client', 'client');

    if (role === 'client') {
      queryBuilder.where('appointment.clientId = :userId', { userId });
    } else {
      queryBuilder.where('appointment.providerId = :userId', { userId });
    }

    const appointments = await queryBuilder.orderBy('appointment.startTime', 'ASC').getMany();

    // Multi-treatment appointments: expose every treatment, not only the first.
    const extraIds = Array.from(new Set(appointments.flatMap(a => a.additionalServiceIds || []).filter(id => !!id && UUID_REGEX.test(id))));
    const extraById = new Map<string, any>();
    if (extraIds.length > 0) {
      const extra = await this.servicesRepository.find({ where: { id: In(extraIds) }, relations: ['treatment'] });
      for (const svc of extra) extraById.set(svc.id, svc);
    }

    // The real doctor of each appointment (QA #34)
    const displayCtx = await loadAppointmentDisplayContext(appointments, this.servicesRepository, this.usersRepository);

    // Add display name to each appointment and sanitize for client
    return appointments.map(apt => {
      const doctor = appointmentDoctor(apt, displayCtx);
      const additionalServices = (apt.additionalServiceIds || [])
        .filter(id => id && id !== apt.serviceId && extraById.has(id))
        .map(id => {
          const svc = extraById.get(id);
          return { id, name: svc?.treatment?.name || svc?.name || 'Treatment', price: Number(svc?.price || 0), durationMinutes: Number(svc?.durationMinutes || 0) };
        });
      const treatmentNames = [apt.service?.treatment?.name || (apt.service as any)?.name, ...additionalServices.map(s => s.name)].filter(Boolean);
      const item: any = {
        ...apt,
        additionalServices,
        treatmentNames,
        treatmentLabel: treatmentNames.join(' + '),
        durationMinutes: Math.round((new Date(apt.endTime).getTime() - new Date(apt.startTime).getTime()) / 60000),
        displayName: this.formatAppointmentDisplayName(apt),
        serviceName: apt.service?.treatment?.name,
        providerName: doctor?.name || null,
        doctorId: doctor?.id || null,
      };

      if (role === 'client') {
        // Internal notes NEVER reach the client (nor a "reason" that is really those notes)
        item.cancellationReason = customerCancellationReason(apt);
        delete item.notes;
        delete item.clinicNotes;
        delete item.appointmentCompletionReport;

        // Client API returns NO bank details
        if (item.clinic) {
          item.clinic = { ...item.clinic };
          delete item.clinic.bankIban;
          delete item.clinic.bankBic;
          delete item.clinic.bankAccountHolder;
          delete item.clinic.bankName;
        }

        // Doctor's personal email/phone never go to clients
        // Staff user objects are reduced to id + display name: a spread of the entity
        // would carry passwordHash and login secrets (QA NEW-1).
        // Only a doctor is shown as the practitioner (QA #34); never a sales/owner account.
        if (item.provider && String(item.provider.role || '').toLowerCase() !== UserRole.DOCTOR) {
          item.provider = null;
        }
        if (item.provider) {
          item.provider = {
            id: item.provider.id,
            firstName: item.provider.firstName,
            lastName: item.provider.lastName,
            profilePictureUrl: item.provider.profilePictureUrl ?? null,
          };
        }
      }

      return item;
    }) as Appointment[];
  }

  async cleanupExpiredHolds(): Promise<void> {
    await this.holdsRepository.delete({
      expiresAt: new Date(),
    });
  }

  // New clinic management methods
  async findClinicAppointments(
    userId: string,
    userRole: string,
    query: { status?: string; date?: string; startDate?: string; endDate?: string; providerId?: string; appointmentSource?: 'clinic_own' | 'platform_broker'; clinicId?: string },
  ): Promise<any[]> {
    try {
      console.log(`[BookingsService] findClinicAppointments called by user: ${userId}, role: ${userRole}`);
      const queryBuilder = this.appointmentsRepository.createQueryBuilder('appointment')
        .leftJoinAndSelect('appointment.clinic', 'clinic')
        .leftJoinAndSelect('appointment.service', 'service')
        .leftJoinAndSelect('service.treatment', 'treatment')
        .leftJoinAndSelect('appointment.provider', 'provider')
        .leftJoinAndSelect('appointment.client', 'client')
        .leftJoinAndSelect('appointment.bookedBy', 'bookedBy')
        .leftJoinAndSelect('appointment.representative', 'representative')
        .leftJoinAndSelect('appointment.executedBy', 'executedBy');

      const normalizedRole = userRole.toLowerCase();
      // 1. Role-based visibility
      if (normalizedRole === 'admin' || normalizedRole === 'super_admin' || normalizedRole === 'manager') {
        queryBuilder.where('1=1');
      } else if (normalizedRole === 'clinic_owner' || normalizedRole === 'secretariat') {
        const user = await this.usersRepository.findOne({ where: { id: userId }, select: ['id'] });
        if (!user) throw new NotFoundException('User not found');
        const clinicIds = await this.clinicIdsForAccount(userId, normalizedRole);

        if (clinicIds.length > 0) {
          queryBuilder.where('appointment.clinicId IN (:...clinicIds)', { clinicIds });
        } else {
          queryBuilder.where('(appointment.providerId = :userId OR appointment.bookedById = :userId)', { userId });
        }
      } else if (normalizedRole === 'doctor') {
        // Doctor only sees their own appointments. When they are the ONLY doctor of their
        // clinic, appointments there without a doctor are theirs too (QA #34).
        const soleClinicId = await this.soleDoctorClinicId(userId);
        if (soleClinicId) {
          queryBuilder.where(
            "(appointment.providerId = :userId OR appointment.executedById = :userId OR (appointment.clinicId = :soleClinicId AND (appointment.providerId IS NULL OR LOWER(CAST(provider.role AS text)) <> 'doctor')))",
            { userId, soleClinicId },
          );
        } else {
          queryBuilder.where('(appointment.providerId = :userId OR appointment.executedById = :userId)', { userId });
        }
      } else if (normalizedRole === 'salesperson') {
        // Sales team view: User requested that sales people should see ALL appointments
        queryBuilder.where('1=1');
        queryBuilder.leftJoinAndSelect('client.customerRecords', 'clientCustomerRecords');
      } else {
        queryBuilder.where('(appointment.providerId = :userId OR appointment.clientId = :userId OR appointment.bookedById = :userId)', { userId });
      }

      // 2. Filters
      queryBuilder.andWhere('appointment.status != :deleted', { deleted: AppointmentStatus.DELETED });

      if (query.status) {
        queryBuilder.andWhere('appointment.status = :status', { status: query.status.toUpperCase() });
      }
      if (query.startDate && query.endDate) {
        const start = new Date(query.startDate);
        start.setDate(start.getDate() - 1);
        const end = new Date(query.endDate);
        end.setDate(end.getDate() + 1);

        queryBuilder.andWhere('appointment.startTime BETWEEN :start AND :end', { 
          start: new Date(start.setHours(0, 0, 0, 0)), 
          end: new Date(end.setHours(23, 59, 59, 999)) 
        });
      } else if (query.date) {
        const date = new Date(query.date);
        const start = new Date(date);
        start.setDate(start.getDate() - 1);
        const end = new Date(date);
        end.setDate(end.getDate() + 1);
        queryBuilder.andWhere('appointment.startTime BETWEEN :start AND :end', { 
          start: new Date(start.setHours(0, 0, 0, 0)), 
          end: new Date(end.setHours(23, 59, 59, 999)) 
        });
      }
      if (query.clinicId) queryBuilder.andWhere('appointment.clinicId = :clinicId', { clinicId: query.clinicId });
      // Staff -> Timeline of a DOCTOR: that doctor's appointments, including the ones of a
      // clinic where they are the only doctor and no doctor was chosen (QA #34).
      // The doctor filter is applied after the effective doctor is resolved below.
      let doctorFilterId: string | null = null;
      let salespersonFilterId: string | null = null;
      if (query.providerId) {
        const target = await this.usersRepository.findOne({ where: { id: query.providerId }, select: ['id', 'role'] as any });
        if (target && String(target.role || '').toLowerCase() === UserRole.DOCTOR) {
          doctorFilterId = target.id;
        } else {
          // Do NOT drop other salespeople's or clinic appointments from the result:
          // they must remain visible as grey "Busy" slots so nobody can double-book over them.
          salespersonFilterId = query.providerId;
        }
      }
      if (query.appointmentSource) queryBuilder.andWhere('appointment.appointmentSource = :source', { source: query.appointmentSource });

      const appointments = await queryBuilder.orderBy('appointment.startTime', 'ASC').getMany();
      const displayCtx = await loadAppointmentDisplayContext(appointments, this.servicesRepository, this.usersRepository);
      console.log(`[BookingsService] Found ${appointments.length} appointments for user ${userId}`);

      // 3. Repeat Customer Logic
      const clientIds = [...new Set(appointments.map(a => a.clientId).filter(Boolean))];
      let repeatClients = new Set<string>();
      if (clientIds.length > 0) {
        try {
          const previous = await this.appointmentsRepository.createQueryBuilder('apt')
            .select('apt.clientId', 'clientId')
            .where('apt.clientId IN (:...clientIds)', { clientIds })
            .andWhere('apt.status = :status', { status: 'COMPLETED' })
            .groupBy('apt.clientId')
            .getRawMany();
          repeatClients = new Set(previous.map(p => p.clientId));
        } catch (repeatErr) {
          console.error('[BookingsService] Repeat client check failed:', repeatErr.message);
        }
      }

      // 3b. Enrich additionalServiceIds with names for tooltip display
      const allAdditionalIds = [
        ...new Set(
          appointments
            .flatMap(a => a.additionalServiceIds || [])
            .filter(Boolean)
        )
      ];
      let additionalServicesMap: Record<string, { id: string; name: string; price: number }> = {};
      if (allAdditionalIds.length > 0) {
        try {
          const additionalSvcs = await this.servicesRepository.find({
            where: { id: In(allAdditionalIds) },
            relations: ['treatment']
          } as any);
          additionalServicesMap = Object.fromEntries(
            additionalSvcs.map((s: any) => [
              s.id,
              { id: s.id, name: s.name || s.treatment?.name || 'Service', price: s.price || 0 }
            ])
          );
        } catch (svcErr) {
          console.error('[BookingsService] Additional services fetch failed:', svcErr.message);
        }
      }

      // 4. Transform & Mask
      const visibleAppointments = doctorFilterId
        ? appointments.filter(apt => appointmentDoctor(apt, displayCtx)?.id === doctorFilterId)
        : appointments;
      const mappedAppointments = visibleAppointments
        .map(apt => {
          const doctor = appointmentDoctor(apt, displayCtx);
          const treatments = appointmentTreatments(apt, displayCtx);
          const isBdMember = Boolean(apt.isBeautyDoctorsClient || (apt.client as any)?.isBeautyDoctorsMember);
          const isClinicPrivate =
            !isBdMember &&
            (apt.appointmentSource === 'clinic_own' ||
              Boolean((apt.client as any)?.profile?.clinicOwnClient) ||
              (!(apt.client as any)?.customerRecords?.length &&
                !['salesperson', 'manager', 'admin', 'super_admin'].includes(String(apt.bookedBy?.role || '').toLowerCase()) &&
                !apt.representativeId));

          // Sales calendar rows: the salesperson who owns the appointment, else "Clinic"
          // (the clinic's own customer, or entered by clinic staff), else "App / no salesperson".
          const bookerRole = String(apt.bookedBy?.role || '').toLowerCase();
          const ownerSalespersonId =
            apt.representativeId ||
            (['salesperson', 'manager', 'admin', 'super_admin'].includes(bookerRole) ? apt.bookedById : null) ||
            null;
          const calendarRow: 'clinic' | 'app' =
            isClinicPrivate || ['clinic_owner', 'doctor', 'secretariat'].includes(bookerRole) ? 'clinic' : 'app';

          // An appointment belongs to its assigned salesperson (representative). Who typed it in
          // (bookedBy) only counts when no representative is set: an appointment the admin or a
          // colleague entered for a salesperson must show as that salesperson's, not the creator's.
          const belongsToSelectedSalesperson =
            !salespersonFilterId ||
            (apt.representativeId
              ? String(apt.representativeId) === String(salespersonFilterId)
              : String(apt.bookedById || '') === String(salespersonFilterId) ||
                String(apt.providerId || '') === String(salespersonFilterId));

          // When filtering by a specific salesperson, hide other people's cancelled/no-show slots
          // (they don't occupy time), and show all other active appointments (other salespeople + clinic)
          // as grey "Busy" so nobody can book over them.
          const upperStatus = String(apt.status || '').toUpperCase();
          if (salespersonFilterId && !belongsToSelectedSalesperson && ['CANCELLED', 'NO_SHOW', 'DELETED'].includes(upperStatus)) {
            return null;
          }

          let isMasked = false;
          // PRIVACY RULE: Doctor/clinic private clients are masked as 'Busy' for Salespeople
          if (normalizedRole === 'salesperson' && isClinicPrivate) {
            isMasked = true;
          }
          // The clinic's own customer (never a BeautyDoctors customer) is "Occupied" for admins
          // and managers too: they see that the time is taken, not who it is.
          if (
            ['admin', 'manager'].includes(normalizedRole) &&
            !isBdMember &&
            (apt.appointmentSource === 'clinic_own' || Boolean((apt.client as any)?.profile?.clinicOwnClient))
          ) {
            isMasked = true;
          }
          // SALES CALENDAR RULE: When a specific salesperson is selected, other salespeople's
          // appointments and clinic appointments appear as grey 'Busy'.
          if (salespersonFilterId && !belongsToSelectedSalesperson) {
            isMasked = true;
          }

          if (isMasked) {
            return {
              id: apt.id,
              startTime: apt.startTime,
              endTime: apt.endTime,
              status: 'BLOCKED',
              clinicId: apt.clinicId,
              clinic: apt.clinic ? { id: apt.clinic.id, name: apt.clinic.name, timezone: apt.clinic.timezone } : null,
              isBlocked: true,
              isMaskedPrivate: true,
              displayName: 'Busy',
              serviceName: 'Busy',
              treatmentLabel: 'Busy',
              treatmentNames: [],
              client: null,
              clientId: null,
              clientDetails: null,
              notes: null,
              isBeautyDoctorsClient: isBdMember,
              isClinicPrivate,
              calendarRow,
              ownerSalespersonId,
              providerId: doctor?.id || apt.providerId || null,
              providerName: doctor?.name || null,
              doctorId: doctor?.id || null,
              doctorName: doctor?.name || null,
            };
          }

          const isStaffBooker = apt.bookedBy &&
            apt.bookedBy.role !== 'client' &&
            apt.bookedBy.id !== apt.clientId;
          const staffRepresentative = apt.representative?.role !== 'client' ? apt.representative : null;
          const booker = isStaffBooker ? apt.bookedBy : staffRepresentative;

          return {
            ...apt,
            displayName: doctor?.name
              ? `${treatments.treatmentLabel || 'Appointment'} with ${doctor.name}`
              : (treatments.treatmentLabel || 'Appointment'),
            serviceName: apt.service?.treatment?.name,
            // All treatments (QA #66) and total duration of the appointment
            treatmentNames: treatments.treatmentNames,
            treatmentLabel: treatments.treatmentLabel,
            durationMinutes: treatments.durationMinutes,
            // The real doctor (QA #34): never the owner/secretary/salesperson who booked it
            providerName: doctor?.name || null,
            doctorId: doctor?.id || null,
            doctorName: doctor?.name || null,
            bookedByInfo: booker ? {
              id: booker.id,
              name: `${booker.firstName || ''} ${booker.lastName || ''}`.trim(),
              role: booker.role || 'salesperson'
            } : (apt.provider && (apt.provider.role === 'SUPER_ADMIN' || apt.provider.role === 'admin' || apt.provider.role === 'salesperson') ? {
              id: apt.provider.id,
              name: `${apt.provider.firstName} ${apt.provider.lastName}`,
              role: apt.provider.role,
            } : null),
            executedByName: apt.executedBy ? `${apt.executedBy.firstName} ${apt.executedBy.lastName}` : null,
            executedByInfo: apt.executedBy ? {
              id: apt.executedBy.id,
              name: `${apt.executedBy.firstName} ${apt.executedBy.lastName}`,
              role: apt.executedBy.role,
            } : null,
            isReturned: repeatClients.has(apt.clientId),
            isBeautyDoctorsClient: isBdMember,
            isClinicPrivate,
            calendarRow,
            ownerSalespersonId,
            // Enriched additional services with names for tooltip display
            additionalServices: (apt.additionalServiceIds || [])
              .map((id: string) => additionalServicesMap[id])
              .filter(Boolean),
          };
        })
        .filter(Boolean);

      // --- Fetch Blocked Slots ---
      const blockedQb = this.blockedTimeSlotsRepository
        .createQueryBuilder('blocked')
        .leftJoinAndSelect('blocked.provider', 'provider')
        .leftJoinAndSelect('blocked.clinic', 'clinic');

      if (query.startDate && query.endDate) {
        const start = new Date(query.startDate);
        start.setDate(start.getDate() - 1);
        const end = new Date(query.endDate);
        end.setDate(end.getDate() + 1);

        blockedQb.andWhere('blocked.startTime BETWEEN :start AND :end', { 
          start: new Date(start.setHours(0, 0, 0, 0)), 
          end: new Date(end.setHours(23, 59, 59, 999)) 
        });
      } else if (query.date) {
        const date = new Date(query.date);
        const start = new Date(date);
        start.setDate(start.getDate() - 1);
        const end = new Date(date);
        end.setDate(end.getDate() + 1);
        blockedQb.andWhere('blocked.startTime BETWEEN :start AND :end', { 
          start: new Date(start.setHours(0, 0, 0, 0)), 
          end: new Date(end.setHours(23, 59, 59, 999)) 
        });
      }

      if (query.clinicId) blockedQb.andWhere('blocked.clinicId = :clinicId', { clinicId: query.clinicId });
      
      if (query.providerId) {
        blockedQb.andWhere('(blocked.providerId IS NULL OR blocked.providerId = :providerId)', { providerId: query.providerId });
      }

      if (normalizedRole === 'clinic_owner' || normalizedRole === 'secretariat') {
        const clinicIds = await this.clinicIdsForAccount(userId, normalizedRole);
        if (clinicIds.length > 0) {
          blockedQb.andWhere('blocked.clinicId IN (:...clinicIds)', { clinicIds });
        }
      } else if (normalizedRole === 'doctor') {
        blockedQb.andWhere('(blocked.providerId = :userId OR blocked.providerId IS NULL)', { userId });
      }

      const blockedSlots = await blockedQb.orderBy('blocked.startTime', 'ASC').getMany();

      // Why a slot is blocked ("MEETING", "Aesthetician unavailable"...) is an internal note of
      // the clinic. Only the clinic and platform admins get it; a customer, or any other role,
      // only learns that the time is not available.
      const mayReadBlockDetails = ['admin', 'super_admin', 'manager', 'clinic_owner', 'secretariat', 'doctor'].includes(normalizedRole);
      const mappedBlockedSlots = blockedSlots.map((slot) => {
        return {
          id: slot.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          status: 'BLOCKED',
          clinicId: slot.clinicId,
          clinic: slot.clinic ? { id: slot.clinic.id, timezone: slot.clinic.timezone } : null,
          isBlocked: true,
          displayName: 'Blocked',
          serviceName: 'Blocked',
          reason: mayReadBlockDetails ? (slot.reason || null) : null,
          isBeautyDoctorsClient: false,
          providerName: mayReadBlockDetails && slot.provider ? `${slot.provider.firstName} ${slot.provider.lastName}` : null,
          bookedByInfo: null,
          isReturned: false,
        };
      });


      return [...mappedAppointments, ...mappedBlockedSlots];
    } catch (err) {
      console.error('[BookingsService] findClinicAppointments 500:', err);
      this.logDebug('findClinicAppointments 500 ERROR', { message: err.message, stack: err.stack });
      throw err;
    }
  }

  /** The clinic of this doctor when they are its only active doctor, else null. */
  private async soleDoctorClinicId(doctorId: string): Promise<string | null> {
    const doctor = await this.usersRepository.findOne({ where: { id: doctorId }, select: ['id', 'assignedClinicId'] as any });
    if (!doctor?.assignedClinicId) return null;
    const count = await this.usersRepository.count({
      where: { assignedClinicId: doctor.assignedClinicId, role: UserRole.DOCTOR, isActive: true } as any,
    });
    return count === 1 ? doctor.assignedClinicId : null;
  }

  async findAppointmentForClinic(
    appointmentId: string,
    userId: string,
    userRole: string,
  ): Promise<Appointment> {
    const queryBuilder = this.appointmentsRepository.createQueryBuilder('appointment')
      .leftJoinAndSelect('appointment.clinic', 'clinic')
      .leftJoinAndSelect('appointment.service', 'service')
      .leftJoinAndSelect('service.treatment', 'treatment')
      .leftJoinAndSelect('appointment.provider', 'provider')
      .leftJoinAndSelect('appointment.client', 'client')
      .where('appointment.id = :appointmentId', { appointmentId });

    // Add role-based filtering
    if (userRole === 'clinic_owner' || userRole === 'secretariat') {
      const availableClinicIds = await this.clinicIdsForAccount(userId, userRole);

      if (availableClinicIds.length > 0) {
        queryBuilder.andWhere('appointment.clinicId IN (:...availableClinicIds)', { availableClinicIds });
      } else {
        queryBuilder.andWhere('appointment.providerId = :userId', { userId });
      }
    } else if (userRole === 'doctor') {
      queryBuilder.andWhere('(appointment.providerId = :userId OR appointment.executedById = :userId)', { userId });
    }
    // Managers can access appointments if they know the ID (and potentially we should check clinic association)
    // For now, we allow access by ID for managers.

    const appointment = await queryBuilder.getOne();

    if (!appointment) {
      throw new NotFoundException('Appointment not found or access denied');
    }

    // Same rule as the main appointment routes: a clinic's own patient is not shown to
    // salespeople, managers or admins (they only see the time as occupied).
    if (['salesperson', 'manager', 'admin'].includes(String(userRole || '').toLowerCase())) {
      const isPrivate =
        !appointment.isBeautyDoctorsClient &&
        !(appointment.client as any)?.isBeautyDoctorsMember &&
        (appointment.appointmentSource === 'clinic_own' ||
          Boolean((appointment.client as any)?.profile?.clinicOwnClient));
      if (isPrivate) {
        throw new ForbiddenException('This appointment is private to the clinic.');
      }
    }

    return appointment;
  }

  async updateAppointmentStatus(
    appointmentId: string,
    rawStatus: AppointmentStatus | string,
    userId: string,
    userRole: string,
    updateData?: any,
  ): Promise<Appointment> {
    // Normalize status input so only the canonical enum ('COMPLETED', never 'completed') is stored.
    const status = this.normalizeStatus(rawStatus);
    // Salespeople may cancel but never delete an appointment (every route ends up here or in softDeleteAppointment)
    if (status === AppointmentStatus.DELETED && String(userRole || '').toLowerCase() === UserRole.SALESPERSON) {
      throw new ForbiddenException('Οι πωλητές δεν μπορούν να διαγράψουν ραντεβού, μόνο να το ακυρώσουν. / Salespeople cannot delete appointments, only cancel them.');
    }
    const appointment = await this.findAppointmentForClinic(appointmentId, userId, userRole);
    const oldStatus = appointment.status;

    if (this.isAppointmentCompleted(appointment)) {
      throw new BadRequestException('Completed appointments are locked and cannot be modified.');
    }

    // Arrived / no-show / completed only from the appointment start time.
    if (BookingsService.STARTED_ONLY_STATUSES.includes(status)) {
      this.assertAppointmentStarted(appointment, `Marking the appointment as ${status}`);
    }

    // Paid appointment cancelled: payment is NOT touched; only an admin may refund explicitly.
    let paidCancellation: { amountPaid: number; refunded: boolean } | null = null;
    if (status === AppointmentStatus.CANCELLED && oldStatus !== AppointmentStatus.CANCELLED && Number(appointment.amountPaid || 0) > 0) {
      const wantsRefund = updateData?.refund === true || updateData?.refund === 'true';
      if (wantsRefund && !this.isAdminRole(userRole)) {
        throw new ForbiddenException('Only an admin can refund a paid appointment.');
      }
      const paidBefore = Number(appointment.amountPaid || 0);
      // The refund itself is written only after the cancellation is saved (below), so a failed
      // save never leaves refunded payments on an active appointment.
      paidCancellation = { amountPaid: paidBefore, refunded: wantsRefund };
    }

    // 1. CONFIRMATION RESTRICTION: Clinique can confirm, sales and admin
    if (status === AppointmentStatus.CONFIRMED) {
      const allowedRoles = [
        UserRole.ADMIN,
        UserRole.SUPER_ADMIN,
        UserRole.SALESPERSON,
        UserRole.MANAGER,
        UserRole.CLINIC_OWNER,
        UserRole.SECRETARIAT,
        UserRole.DOCTOR,
      ];
      if (!allowedRoles.includes(userRole as UserRole)) {
        throw new ForbiddenException('You are not allowed to confirm appointments. Please contact your Beauty Doctors representative.');
      }
    }

    // 2. EXECUTION & RECALCULATION LOGIC
    if (status === AppointmentStatus.EXECUTED || status === AppointmentStatus.COMPLETED) {
      appointment.serviceExecuted = true;
      appointment.executedAt = new Date();
      appointment.executedById = userId;
      appointment.completedAt = new Date();

      // Update details shared during the execution phase
      if (updateData?.serviceId) appointment.serviceId = updateData.serviceId;
      if (updateData?.totalAmount !== undefined) appointment.totalAmount = Number(updateData.totalAmount);
      // amountPaid is derived from the payment ledger only (recordPayment); never set it from input.
      if (updateData?.rewardPointsRedeemed) appointment.rewardPointsRedeemed = Number(updateData.rewardPointsRedeemed);

      // RULE: Persistence of isReturned flag
      if (!appointment.isReturned) {
        try {
          const previousDone = await this.appointmentsRepository.findOne({
            where: { clientId: appointment.clientId, status: In([AppointmentStatus.COMPLETED, AppointmentStatus.EXECUTED]) },
            order: { completedAt: 'DESC' },
          });
          appointment.isReturned = !!previousDone;
        } catch (rErr) {
          console.error('[BookingsService] Ret check failed:', rErr.message);
        }
      }

      // TRIGGER NOTIFICATION: Every execution must notify sales and admin
      this.eventEmitter.emit('appointment.executed', {
        appointment,
        performedBy: userId
      });
    }

    if (status === AppointmentStatus.CANCELLED) {
      appointment.cancelledAt = new Date();
      appointment.cancelledById = userId;
      appointment.isLateCancellation = this.isLateCancellation(appointment);
      // Reason shown to the client (QA Y33). ONLY an explicitly entered reason: the notes are
      // internal and are never copied into it.
      const reason = String(updateData?.reason ?? updateData?.cancellationReason ?? '').trim();
      if (reason) appointment.cancellationReason = reason.slice(0, 1000);
      // Release any active hold on this slot immediately so the time can be rebooked right away.
      try {
        await this.holdsRepository.delete({
          clinicId: appointment.clinicId,
          startTime: appointment.startTime,
        });
      } catch (holdErr) {
        console.error('[BookingsService] Failed to clear hold on cancel:', holdErr?.message);
      }
    } else if (status === AppointmentStatus.NO_SHOW) {
      appointment.noShowMarkedAt = new Date();
      appointment.noShowMarkedById = userId;
      // Amounts kept (price for history, amountPaid ledger-derived).
    }

    if (updateData?.notes && updateData.notes.trim()) {
      const newNote = updateData.notes.trim();
      appointment.notes = appointment.notes && !appointment.notes.includes(newNote)
        ? `${appointment.notes}\n${newNote}`
        : (appointment.notes || newNote);
    }
    if (updateData?.treatmentDetails) appointment.treatmentDetails = updateData.treatmentDetails;

    appointment.status = status;
    const saved = await this.appointmentsRepository.save(appointment);
    if (paidCancellation?.refunded) {
      // recordPayment(REFUND) lowers amountPaid in the DB after the save, so nothing stale is written back
      await this.refundAppointmentPayments(saved.id, userId, 'Refund on cancellation (admin decision)');
    }
    const updated = await this.findById(saved.id);

    if (paidCancellation) {
      await this.handlePaidAppointmentCancelled(updated, {
        amountPaid: paidCancellation.amountPaid,
        refunded: paidCancellation.refunded,
        cancelledById: userId,
        cancelledByRole: userRole,
      });
    }

    // 3. The linked confirmation-call task follows the appointment via the CRM listener
    //    ('appointment.calendar.dirty' / 'appointment.executed'); no follow-up tasks are created.

    // 4. NOTIFICATION (one event; recipients decided by the listener)
    if (oldStatus !== status) {
      this.emitStatusNotification(updated.id, status, userId, Number(appointment.amountPaid || 0));
    }

    // This clinic-scoped path previously only emitted `appointment.executed`. Emit a
    // dedicated calendar-sync signal (not the shared status.changed event, to avoid
    // altering existing listeners) so Google Calendar reliably reflects confirmations,
    // cancellations and no-shows made here too.
    if (oldStatus !== status) {
      this.eventEmitter.emit('appointment.calendar.dirty', {
        appointmentId: updated.id,
      });
    }

    return updated;
  }

  async completeAppointmentWithPayment(
    appointmentId: string,
    userId: string,
    userRole: string,
    paymentData?: RecordPaymentDto,
    treatmentDetails?: any,
    completionReport?: {
      patientCame: boolean;
      servicePerformed: string;
      amountPaid: number;
      renewalDate?: string;
      notes?: string;
    },
    serviceId?: string,
    giftCardCode?: string,
    // amountReceivedNow: what the customer pays at this moment (earlier payments stay as they are).
    // settleBalance: the customer pays whatever is still open. totalAmount: an explicitly agreed price.
    paymentOptions?: { amountReceivedNow?: number; settleBalance?: boolean; totalAmount?: number },
  ): Promise<Appointment> {
    console.log('[BookingsService] completeAppointmentWithPayment HIT!', { appointmentId, serviceId, hasGiftCard: !!giftCardCode });
    const appointment = await this.findAppointmentForClinic(appointmentId, userId, userRole);
    if (this.isAppointmentCompleted(appointment)) {
      throw new BadRequestException('This appointment has already been completed and is locked.');
    }
    // Completion and payments only from the appointment start time.
    this.assertAppointmentStarted(appointment, 'Completing the appointment');
    const oldStatus = appointment.status;
    const oldTotal = Number(appointment.totalAmount ?? 0);
    const oldAdvance = Number(appointment.advancePaymentAmount ?? 0);

    appointment.status = AppointmentStatus.COMPLETED;
    appointment.completedAt = new Date();
    appointment.executedAt = new Date();
    appointment.serviceExecuted = true;
    if (userId) {
      appointment.executedById = userId;
    }

    if (serviceId) {
      appointment.serviceId = serviceId;
    }

    if (treatmentDetails) {
      appointment.treatmentDetails = treatmentDetails;
    }

    if (paymentData) {
      // The amount typed at completion is a PAYMENT, never the price: the agreed price of the
      // appointment is kept, so a part payment leaves its balance open (client report 22/12:
      // price 150, 100 paid earlier, 100 typed again -> the price became 100 and the 50 vanished).
      const visitTotal = Number(paymentData.amount || 0);
      appointment.paymentMethod = paymentData.paymentMethod;
      if (paymentData.isAdvancePayment) {
        appointment.advancePaymentAmount = paymentData.amount;
      }
      if (paymentData.notes && paymentData.notes.trim()) {
        const newNote = paymentData.notes.trim();
        appointment.notes = appointment.notes && !appointment.notes.includes(newNote)
          ? `${appointment.notes}\n${newNote}`
          : (appointment.notes || newNote);
      }

      // Handle Gift Card Redemption
      if (giftCardCode && paymentData.amount > 0) {
        try {
          const giftCard = await this.financialService.validateGiftCard(giftCardCode);
          if (giftCard && giftCard.valid) {
            const discount = Math.min(giftCard.balance, paymentData.amount);
            console.log(`[BookingsService] Redeeming Gift Card ${giftCard.id} for amount ${discount}`);

            // Atomically debit the card first (only if it still holds enough), so two parallel
            // completions cannot both spend the same balance.
            const debit = await this.appointmentsRepository.manager
              .createQueryBuilder()
              .update('GiftCard')
              .set({
                balance: () => 'GREATEST(0, "balance" - :discount)',
                isActive: () => '("balance" - :discount) > 0',
                redeemedByUserId: appointment.clientId,
                redeemedAt: new Date(),
                redeemedAppointmentId: appointment.id,
              })
              .where('id = :id AND "isActive" = true AND "balance" >= :discount', { id: giftCard.id, discount })
              .execute();
            if (!debit.affected) {
              throw new Error('Gift card balance changed concurrently; not redeemed');
            }

            // Record Gift Card Payment explicitly
            await this.financialService.recordPayment({
              appointmentId: appointment.id,
              clinicId: appointment.clinicId, // Clinic gets the revenue attribution
              clientId: appointment.clientId,
              providerId: appointment.providerId,
              amount: discount,
              method: RecordPaymentMethod.GIFT_CARD,
              type: PaymentType.PAYMENT,
              notes: `Gift Card Redeemed: Code ${giftCardCode}`,
              recordedById: userId,
            });

            // Reduce remaining amount for the rest of the logic
            paymentData.amount = Math.max(0, paymentData.amount - discount);
          }
        } catch (gcErr) {
          console.error('[BookingsService] Gift Card redemption failed:', gcErr.message);
        }
      }

      // Record what is still open as a NEW payment (including €0 settlements). Earlier (partial)
      // payments are never overwritten, so each payment keeps its own amount and method.
      try {
        const type = paymentData.isAdvancePayment ? PaymentType.DEPOSIT : PaymentType.PAYMENT;
        let toRecord = Number(paymentData.amount || 0);
        let isZeroSettlement = false;
        if (!paymentData.isAdvancePayment) {
          const round2 = (v: number) => Math.round(v * 100) / 100;
          const amountOrNull = (v: any) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? round2(Number(v)) : null);
          const summary = await this.financialService.getAppointmentPaymentSummary(appointment.id);
          const alreadyPaid = round2(Number(summary.paid || 0) + Number(summary.giftCardRedeemed || 0));
          const receivedNow = amountOrNull(paymentOptions?.amountReceivedNow);
          const settleBalance = paymentOptions?.settleBalance === true;
          // A price is only taken from screens that send it on purpose (together with one of the new fields).
          const explicitTotal = receivedNow !== null || settleBalance ? amountOrNull(paymentOptions?.totalAmount) : null;
          let total = explicitTotal !== null ? explicitTotal : oldTotal;

          if (settleBalance) {
            toRecord = Math.max(0, round2(total - alreadyPaid));
          } else if (receivedNow !== null) {
            toRecord = receivedNow;
          } else {
            // Older screens send the amount paid so far for the visit: only what is not in the ledger yet is new.
            toRecord = Math.max(0, round2(visitTotal - alreadyPaid));
          }
          // No price yet, or more collected than the price: the price follows what was paid. It is never lowered.
          const paidAfter = round2(alreadyPaid + toRecord);
          if (paidAfter > total) total = paidAfter;
          appointment.totalAmount = total;
          isZeroSettlement = toRecord === 0 && total === 0 && alreadyPaid === 0 && !summary.isFullyPaid;
        }
        if (toRecord > 0 || isZeroSettlement) {
          await this.financialService.recordPayment({
            appointmentId: appointment.id,
            clinicId: appointment.clinicId,
            clientId: appointment.clientId,
            providerId: appointment.providerId,
            amount: toRecord > 0 ? toRecord : 0,
            method: String(paymentData.paymentMethod || 'cash').toLowerCase() as any,
            type,
            notes: paymentData.notes,
            recordedById: userId,
          });
        }
      } catch (fErr) {
        console.error('[BookingsService] Revenue update failed:', fErr.message, fErr.stack);
      }

      // RULE: Always re-sync the in-memory appointment.amountPaid AFTER recording a payment 
      // to ensure the final .save() doesn't overwrite the DB with stale zero data.
      try {
        const records = await this.financialService['paymentRecordsRepository'].find({ where: { appointmentId: appointment.id } });
        appointment.amountPaid = records.reduce((acc, r) => {
          const sign = (r.type === PaymentType.REFUND || r.type === PaymentType.VOID) ? -1 : 1;
          return acc + (Number(r.amount || 0) * sign);
        }, 0);
      } catch (sumErr) {
        console.error('[BookingsService] Final amountPaid sync failed:', sumErr.message);
      }
    }

    // Handle completion report
    if (completionReport) {
      appointment.showStatus = completionReport.patientCame ? 'showed_up' : 'no_show';
      appointment.serviceExecuted = completionReport.patientCame && !!completionReport.servicePerformed;
      if (completionReport.notes && completionReport.notes.trim()) {
        const newNote = completionReport.notes.trim();
        appointment.clinicNotes = appointment.clinicNotes && !appointment.clinicNotes.includes(newNote)
          ? `${appointment.clinicNotes}\n${newNote}`
          : (appointment.clinicNotes || newNote);
      }

      // Store completion report
      appointment.appointmentCompletionReport = {
        patientCame: completionReport.patientCame,
        servicePerformed: completionReport.servicePerformed || '',
        amountPaid: completionReport.amountPaid,
        renewalDate: completionReport.renewalDate ? new Date(completionReport.renewalDate) : undefined,
        notes: completionReport.notes,
        recordedAt: new Date(),
        recordedById: userId,
      };

      // Price from the report; amountPaid stays ledger-derived (never set without a payment record).
      // Only when the appointment has no price yet: an agreed price is never replaced by an amount paid.
      if (completionReport.amountPaid !== undefined && completionReport.amountPaid !== null && !paymentData && !(oldTotal > 0)) {
        appointment.totalAmount = completionReport.amountPaid;
      }
    }

    // RULE 8: Compute & persist isReturned at completion time (strict definition)
    try {
      const previousDone = await this.appointmentsRepository.findOne({
        where: {
          clientId: appointment.clientId,
          status: AppointmentStatus.COMPLETED,
        },
        order: { completedAt: 'DESC' },
      });
      // isReturned = true if there is ANY prior completed appointment for this client
      // (we check completedAt to ensure it's strictly before this appointment's scheduledTime)
      appointment.isReturned = !!previousDone && new Date(previousDone.completedAt) < new Date(appointment.startTime);
    } catch (returnedErr) {
      console.error('[BookingsService] isReturned check failed:', returnedErr.message);
      appointment.isReturned = false;
    }

    const savedAppointment = await this.appointmentsRepository.save(appointment);

    // RULE 9: Auto-complete related CRM task that triggered this appointment
    try {
      const relatedTasks = await this.crmService['crmActionsRepository']?.find?.({ where: { relatedAppointmentId: appointmentId, status: 'pending' } });
      if (relatedTasks?.length) {
        for (const task of relatedTasks) {
          await this.crmService['crmActionsRepository'].update(task.id, { status: 'completed', completedAt: new Date() });
        }
      }
    } catch (taskErr) {
      console.error('[BookingsService] Task auto-complete failed:', taskErr.message);
    }

    const newTotal = Number(savedAppointment.totalAmount ?? 0);
    const newAdvance = Number(savedAppointment.advancePaymentAmount ?? 0);

    this.eventEmitter.emit('audit.log', {
      userId,
      action: 'APPOINTMENT_COMPLETED',
      resource: 'appointments',
      resourceId: savedAppointment.id,
      changes: {
        before: { status: oldStatus, totalAmount: oldTotal, advancePaymentAmount: oldAdvance },
        after: { status: savedAppointment.status, totalAmount: newTotal, advancePaymentAmount: newAdvance },
      },
      data: {
        appointmentId,
        paymentMethod: savedAppointment.paymentMethod,
        clientName: appointment.client ? `${appointment.client.firstName} ${appointment.client.lastName}` : 'Guest',
        therapyName: appointment.service?.treatment?.name || 'Treatment'
      },
    });

    // Emit event for notifications and loyalty
    this.eventEmitter.emit('appointment.status.changed', {
      appointment: savedAppointment,
      oldStatus,
      newStatus: AppointmentStatus.COMPLETED,
    });
    this.eventEmitter.emit(APPOINTMENT_NOTIFY_EVENT, { kind: 'completed', appointmentId: savedAppointment.id, actorId: userId });

    return savedAppointment;
  }

  async recordAppointmentPayment(
    appointmentId: string,
    amount: number,
    method: string,
    notes: string,
    userId: string,
    actorRole?: string,
  ): Promise<any> {
    const appointment = await this.findById(appointmentId);
    if (!appointment) throw new NotFoundException('Appointment not found');
    // A completed appointment is locked for everyone except the Super Admin, who can still
    // record a payment on it (administrative corrections).
    if (this.isAppointmentCompleted(appointment) && !this.isSuperAdminRole(actorRole)) {
      throw new BadRequestException('Completed appointments are locked and payments cannot be modified.');
    }
    this.assertAppointmentStarted(appointment, 'Recording a payment');
    const numericAmount = Number(amount);
    await this.assertWithinBalance(appointmentId, numericAmount);

    // Normalize method to lowercase to match PaymentMethod enum (cash, card, pos, etc.)
    const normalizedMethod = method?.toLowerCase() as any;

    const aptPatch: any = { paymentMethod: normalizedMethod };
    // Recording a €0 payment when nothing has been paid settles the visit at €0 cleanly.
    if (numericAmount === 0) {
      const summary = await this.financialService.getAppointmentPaymentSummary(appointmentId);
      if (summary.paid === 0 && summary.giftCardRedeemed === 0 && summary.total > 0) {
        aptPatch.totalAmount = 0;
      }
    }

    await this.appointmentsRepository.update(appointmentId, aptPatch);

    return this.financialService.recordPayment({
      appointmentId: appointment.id,
      clinicId: appointment.clinicId,
      clientId: appointment.clientId,
      providerId: appointment.providerId,
      amount: numericAmount,
      method: normalizedMethod,
      notes: notes,
      recordedById: userId,
      type: PaymentType.PAYMENT
    });
  }

  /**
   * Corrects a payment that was entered wrongly (amount and/or cash-card). The wrong entry is
   * voided and, unless the right amount is 0, a new payment is recorded: nothing is erased, the
   * ledger keeps both lines. Admins only; on a completed appointment only the Super Admin.
   */
  async correctAppointmentPayment(
    appointmentId: string,
    paymentId: string,
    data: { amount?: number | string | null; method?: string | null; notes?: string | null },
    userId: string,
    actorRole?: string,
  ): Promise<any> {
    const role = String(actorRole || '').toUpperCase();
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only an admin can correct a recorded payment.');
    }
    const appointment = await this.findById(appointmentId);
    if (!appointment) throw new NotFoundException('Appointment not found');
    if (this.isAppointmentCompleted(appointment) && !this.isSuperAdminRole(actorRole)) {
      throw new BadRequestException('Completed appointments are locked: only the Super Admin can correct their payments.');
    }

    const original = await this.financialService.findPaymentRecord(paymentId);
    if (!original || original.appointmentId !== appointmentId) {
      throw new NotFoundException('Payment not found on this appointment');
    }
    const isPayment = original.type === PaymentType.PAYMENT;
    if (!isPayment || String(original.status).toLowerCase() !== 'completed') {
      throw new BadRequestException('Only a recorded (completed) payment can be corrected.');
    }
    // Money taken online went through the bank: it is refunded, never rewritten here.
    if (original.transactionReference) {
      throw new BadRequestException('Η online πληρωμή δεν διορθώνεται εδώ· χρειάζεται επιστροφή χρημάτων. / An online payment cannot be corrected here; it needs a refund.');
    }

    const oldAmount = Number(original.amount || 0);
    const newAmount = data?.amount == null || data.amount === '' ? oldAmount : Number(data.amount);
    if (!Number.isFinite(newAmount) || newAmount < 0) {
      throw new BadRequestException('Invalid amount');
    }
    const newMethod = String(data?.method || original.method || '').toLowerCase();
    if (!['cash', 'card', 'pos', 'bank_transfer'].includes(newMethod)) {
      throw new BadRequestException('Invalid payment method');
    }
    if (newAmount === oldAmount && newMethod === String(original.method || '').toLowerCase()) {
      throw new BadRequestException('Nothing to correct: amount and method are unchanged.');
    }

    // The corrected amount may not push the appointment over its price.
    const summary = await this.financialService.getAppointmentPaymentSummary(appointmentId);
    const paidWithoutThis = Math.round((summary.paid - oldAmount + summary.giftCardRedeemed) * 100) / 100;
    if (newAmount > 0 && paidWithoutThis + newAmount > summary.total + 0.001) {
      const max = Math.max(0, Math.round((summary.total - paidWithoutThis) * 100) / 100);
      throw new BadRequestException(
        `Το ποσό ξεπερνά την τιμή του ραντεβού (μέγιστο €${max.toFixed(2)}). / The amount exceeds the appointment price (maximum €${max.toFixed(2)}).`,
      );
    }

    const reason = String(data?.notes || '').trim();
    const label = `Διόρθωση πληρωμής: €${oldAmount.toFixed(2)} ${String(original.method || '').toUpperCase()} → €${newAmount.toFixed(2)} ${newMethod.toUpperCase()}`;
    await this.financialService.voidPayment(paymentId, reason ? `${label} (${reason})` : label, userId);

    if (newAmount > 0) {
      await this.financialService.recordPayment({
        appointmentId: appointment.id,
        clinicId: appointment.clinicId,
        clientId: appointment.clientId,
        providerId: appointment.providerId,
        salespersonId: original.salespersonId || undefined,
        amount: newAmount,
        method: newMethod as any,
        notes: reason ? `${label} (${reason})` : label,
        metadata: { correctionOf: paymentId },
        recordedById: userId,
        type: PaymentType.PAYMENT,
      });
    }
    return this.financialService.getAppointmentPaymentSummary(appointmentId);
  }

  // RULE 7: Soft-delete an appointment (sets status = DELETED, voids revenue)
  async softDeleteAppointment(appointmentId: string, userId: string, userRole: string): Promise<Appointment> {
    if (String(userRole || '').toLowerCase() === UserRole.SALESPERSON) {
      throw new ForbiddenException('Οι πωλητές δεν μπορούν να διαγράψουν ραντεβού, μόνο να το ακυρώσουν. / Salespeople cannot delete appointments, only cancel them.');
    }
    const appointment = await this.findAppointmentForClinic(appointmentId, userId, userRole);

    // Only the Super Admin may delete a completed appointment (its revenue is voided below).
    if (this.isAppointmentCompleted(appointment) && !this.isSuperAdminRole(userRole)) {
      throw new BadRequestException('Completed appointments are locked and cannot be deleted.');
    }

    if (appointment.status === AppointmentStatus.DELETED) {
      throw new BadRequestException('Appointment is already deleted');
    }

    // Void revenue if payment was recorded
    try {
      await this.financialService['paymentRecordsRepository']?.update?.(
        { appointmentId },
        { notes: `VOIDED: Appointment soft-deleted by userId=${userId} at ${new Date().toISOString()}` }
      );
    } catch (voidErr) {
      console.error('[BookingsService] Payment void failed during soft-delete:', voidErr.message);
    }

    await this.appointmentsRepository.update(appointmentId, {
      status: AppointmentStatus.DELETED,
      cancelledAt: new Date(),
      cancelledById: userId,
      amountPaid: 0,
      totalAmount: 0,
    });

    // Release any active hold for this time slot immediately
    try {
      await this.holdsRepository.delete({
        clinicId: appointment.clinicId,
        startTime: appointment.startTime,
      });
    } catch (holdErr) {
      console.error('[BookingsService] Failed to clear hold on soft-delete:', holdErr?.message);
    }

    this.eventEmitter.emit('audit.log', {
      userId,
      action: 'APPOINTMENT_SOFT_DELETE',
      resource: 'appointments',
      resourceId: appointmentId,
      data: {
        appointmentId,
        previousStatus: appointment.status,
        clinicId: appointment.clinicId,
        clientName: appointment.client ? `${appointment.client.firstName} ${appointment.client.lastName}` : 'Guest',
        therapyName: appointment.service?.treatment?.name || 'Treatment'
      },
    });

    // Dedicated calendar-sync signal (not the shared status.changed event, to avoid
    // altering existing notification/loyalty listeners) so Google Calendar removes the event.
    this.eventEmitter.emit('appointment.calendar.dirty', { appointmentId });
    this.eventEmitter.emit(APPOINTMENT_NOTIFY_EVENT, { kind: 'deleted', appointmentId, actorId: userId });

    return this.findById(appointmentId);
  }

  async recordPayment(
    appointmentId: string,
    userId: string,
    paymentData: RecordPaymentDto,
    actorRole?: string,
  ): Promise<Appointment> {
    const appointment = await this.findAppointmentForClinic(appointmentId, userId, 'admin');
    if (this.isAppointmentCompleted(appointment) && !this.isSuperAdminRole(actorRole)) {
      throw new BadRequestException('Completed appointments are locked and payments cannot be modified.');
    }
    this.assertAppointmentStarted(appointment, 'Recording a payment');
    const beforeAdvance = Number(appointment.advancePaymentAmount ?? 0);
    const beforeTotal = Number(appointment.totalAmount ?? 0);

    // `amount` is the money received now (partial payments and €0 settlements allowed).
    const numericAmount = Number(paymentData.amount);
    if (paymentData.isAdvancePayment) {
      appointment.advancePaymentAmount = Number(appointment.advancePaymentAmount || 0) + Number(paymentData.amount || 0);
    } else {
      await this.assertWithinBalance(appointment.id, numericAmount);
      if (numericAmount === 0) {
        const summary = await this.financialService.getAppointmentPaymentSummary(appointment.id);
        if (summary.paid === 0 && summary.giftCardRedeemed === 0 && summary.total > 0) {
          appointment.totalAmount = 0;
        }
      }
    }

    appointment.paymentMethod = paymentData.paymentMethod;
    if (paymentData.notes && paymentData.notes.trim()) {
      const newNote = paymentData.notes.trim();
      appointment.notes = appointment.notes && !appointment.notes.includes(newNote)
        ? `${appointment.notes}\n${newNote}`
        : (appointment.notes || newNote);
    }

    const savedAppointment = await this.appointmentsRepository.save(appointment);

    this.eventEmitter.emit('audit.log', {
      userId,
      action: 'APPOINTMENT_PAYMENT_RECORD',
      resource: 'appointments',
      resourceId: appointmentId,
      changes: {
        before: { advancePaymentAmount: beforeAdvance, totalAmount: beforeTotal },
        after: {
          advancePaymentAmount: Number(savedAppointment.advancePaymentAmount ?? 0),
          totalAmount: Number(savedAppointment.totalAmount ?? 0),
        },
      },
      data: {
        appointmentId,
        amount: paymentData.amount,
        method: paymentData.paymentMethod,
        isAdvance: paymentData.isAdvancePayment,
        clientName: appointment.client ? `${appointment.client.firstName} ${appointment.client.lastName}` : 'Guest',
        therapyName: appointment.service?.treatment?.name || 'Treatment'
      },
    });

    // Record in PaymentRecord
    await this.financialService.recordPayment({
      appointmentId: appointment.id,
      clinicId: appointment.clinicId,
      clientId: appointment.clientId,
      providerId: appointment.providerId,
      amount: paymentData.amount,
      method: paymentData.paymentMethod as any,
      type: paymentData.isAdvancePayment ? PaymentType.DEPOSIT : PaymentType.PAYMENT,
      notes: paymentData.notes,
      recordedById: userId,
    });

    // Emit event to update CRM metrics (lifetime value, etc.)
    this.eventEmitter.emit('appointment.status.changed', {
      appointment: savedAppointment,
      oldStatus: appointment.status,
      newStatus: appointment.status,
    });

    return savedAppointment;
  }

  async getAppointmentPayments(
    appointmentId: string,
    userId: string,
    userRole: string,
  ): Promise<any[]> {
    const appointment = await this.findAppointmentForClinic(appointmentId, userId, userRole);

    // Return payment information from the appointment
    return [
      {
        id: appointment.id,
        paymentMethod: appointment.paymentMethod,
        advancePaymentAmount: appointment.advancePaymentAmount,
        totalAmount: appointment.totalAmount,
        recordedAt: appointment.updatedAt,
      },
    ];
  }

  async getClinicAppointmentAnalytics(
    userId: string,
    userRole: string,
    query: { startDate?: string; endDate?: string; serviceId?: string; clinicId?: string },
  ): Promise<any> {
    const qb = this.appointmentsRepository.createQueryBuilder('appointment');

    // Authorization filter
    const normalizedRole = String(userRole || '').toLowerCase();
    if (normalizedRole === 'admin' || normalizedRole === 'super_admin') {
      qb.where('1=1');
      if (query.clinicId) {
        qb.andWhere('appointment.clinicId = :clinicId', { clinicId: query.clinicId });
      }
    } else if (normalizedRole === 'clinic_owner' || normalizedRole === 'secretariat' || normalizedRole === 'doctor') {
      const clinicIds = await this.clinicIdsForAccount(userId, normalizedRole);
      if (clinicIds.length > 0) {
        const scopedIds = query.clinicId
          ? clinicIds.filter((id) => id === query.clinicId)
          : clinicIds;
        if (scopedIds.length > 0) {
          qb.andWhere('appointment.clinicId IN (:...clinicIds)', { clinicIds: scopedIds });
        } else {
          qb.andWhere('1=0');
        }
      } else {
        qb.andWhere('appointment.providerId = :userId', { userId });
      }
    } else if (normalizedRole === 'manager' && query.clinicId) {
      qb.andWhere('appointment.clinicId = :clinicId', { clinicId: query.clinicId });
    } else {
      qb.where('appointment.providerId = :userId', { userId });
    }

    // Same appointments as the clinic Dashboard / calendar list: soft-deleted ones never count.
    qb.andWhere('appointment.status != :deletedStatus', { deletedStatus: AppointmentStatus.DELETED });

    // Period = whole Europe/Athens calendar days, both ends inclusive. A date-only endDate used
    // to become 00:00 UTC of that day, which dropped every appointment of the last day (and so
    // "today" and anything upcoming) from the count.
    const period = revenueDayRange(query.startDate, query.endDate);
    if (period.startDate) {
      qb.andWhere('appointment.startTime >= :periodStart', { periodStart: period.startDate });
    }
    if (period.endDate) {
      qb.andWhere('appointment.startTime <= :periodEnd', { periodEnd: period.endDate });
    }

    if (query.serviceId) {
      qb.andWhere('appointment.serviceId = :serviceId', { serviceId: query.serviceId });
    }

    const appointments = await qb.getMany();

    const totalAppointments = appointments.length;
    const completedAppointments = appointments.filter(a => a.status === AppointmentStatus.COMPLETED || a.status === AppointmentStatus.EXECUTED).length;
    const cancelledAppointments = appointments.filter(a => a.status === AppointmentStatus.CANCELLED || a.status === AppointmentStatus.DELETED).length;
    const noShows = appointments.filter(a => a.status === AppointmentStatus.NO_SHOW).length;
    // Revenue: ONE shared definition (payments received, EUR, net of refunds, by payment date).
    const revenueFilters = await this.resolveRevenueScope(userId, userRole, query);
    const totalRevenue = await getPaidRevenueTotal(this.appointmentsRepository.manager, revenueFilters);
    const averageAppointmentValue = completedAppointments > 0 ? totalRevenue / completedAppointments : 0;

    return {
      totalAppointments,
      completedAppointments,
      cancelledAppointments,
      noShows,
      totalRevenue,
      currency: 'EUR',
      averageAppointmentValue,
      period: { startDate: query.startDate, endDate: query.endDate },
      clinicId: query.clinicId || null,
    };
  }

  /**
   * Revenue scope for clinic-side analytics: admins see everything (or one clinic), clinic
   * staff only their own clinic(s), a doctor without a clinic only payments where they are
   * the provider. Period = payment date.
   */
  private async resolveRevenueScope(
    userId: string,
    userRole: string,
    query: { startDate?: string; endDate?: string; clinicId?: string },
  ): Promise<RevenueFilters> {
    const filters: RevenueFilters = {};
    if (query.startDate) filters.startDate = new Date(query.startDate);
    if (query.endDate) {
      const end = new Date(query.endDate);
      // A date-only end (yyyy-MM-dd) includes the whole day.
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.endDate))) end.setUTCHours(23, 59, 59, 999);
      filters.endDate = end;
    }

    const role = String(userRole || '').toLowerCase();
    if (this.isAdminRole(role)) {
      if (query.clinicId) filters.clinicId = query.clinicId;
    } else if (role === 'clinic_owner' || role === 'secretariat' || role === 'doctor') {
      const clinicIds = await this.clinicIdsForAccount(userId, role);
      if (clinicIds.length > 0) {
        filters.clinicIds = query.clinicId ? clinicIds.filter(id => id === query.clinicId) : clinicIds;
      } else {
        filters.providerId = userId;
      }
    } else if (role === 'manager' && query.clinicId) {
      filters.clinicId = query.clinicId;
    } else {
      filters.providerId = userId;
    }
    return filters;
  }

  async getClinicRevenueAnalytics(
    userId: string,
    userRole: string,
    query: { startDate?: string; endDate?: string; serviceId?: string; clinicId?: string },
  ): Promise<any> {
    // ONE figure for every revenue page: payments received (EUR), net of refunds/voids,
    // by payment date, scoped to the caller's clinic(s). Unpaid / future visits never count.
    const filters = await this.resolveRevenueScope(userId, userRole, query);
    const manager = this.appointmentsRepository.manager;
    const totalRevenue = await getPaidRevenueTotal(manager, filters);

    // Revenue by treatment (same rules, grouped by the appointment's primary treatment).
    const rows = await buildPaidRevenueQuery(manager, filters, 'p')
      .leftJoin('p_apt.service', 'svc')
      .leftJoin('svc.treatment', 'tr')
      .select(`COALESCE(tr.name, 'Other')`, 'serviceName')
      .addSelect(netPaidExpression('p'), 'revenue')
      .addSelect('COUNT(DISTINCT p.appointmentId)', 'count')
      .groupBy('tr.name')
      .getRawMany();
    const revenueByService = rows
      .map((r: any) => ({
        serviceName: r.serviceName ?? r.servicename ?? 'Other',
        revenue: Number(r.revenue || 0),
        count: Number(r.count || 0),
      }))
      .filter(r => r.revenue !== 0)
      .sort((a, b) => b.revenue - a.revenue);

    const paidVisits = revenueByService.reduce((sum, r) => sum + r.count, 0);
    const averageAppointmentValue = paidVisits > 0 ? totalRevenue / paidVisits : 0;

    return {
      totalRevenue,
      currency: 'EUR',
      averageAppointmentValue,
      revenueByService,
      period: { startDate: query.startDate, endDate: query.endDate },
      clinicId: query.clinicId || null,
    };
  }

  async getRepeatClientForecast(
    userId: string,
    userRole: string,
    query: { startDate?: string; endDate?: string; clinicId?: string },
  ): Promise<any> {
    const qb = this.appointmentsRepository.createQueryBuilder('appointment')
      .leftJoinAndSelect('appointment.client', 'client');

    // Permissions
    if (userRole === 'clinic_owner' || userRole === 'secretariat') {
      qb.leftJoin('appointment.clinic', 'clinic')
        .where('clinic.ownerId = :userId', { userId });
    } else if (userRole === 'manager' && query.clinicId) {
      qb.andWhere('appointment.clinicId = :clinicId', { clinicId: query.clinicId });
    } else if (userRole === 'admin' || userRole === 'SUPER_ADMIN') {
      qb.where('1=1');
    } else {
      qb.where('appointment.providerId = :userId', { userId });
    }

    const appointments = await qb.getMany();

    // Map clients to their visits
    const clientMap = new Map<string, any>();
    appointments.forEach(a => {
      if (!a.clientId) return;
      const current = clientMap.get(a.clientId) || {
        id: a.clientId,
        name: a.client ? `${a.client.firstName} ${a.client.lastName}` : 'Guest',
        visitCount: 0,
        lastVisit: a.startTime,
        totalRevenue: 0,
        expectedNextVisit: null,
      };
      current.visitCount += 1;
      if (new Date(a.startTime) > new Date(current.lastVisit)) {
        current.lastVisit = a.startTime;
      }
      current.totalRevenue += Number(a.amountPaid || 0);
      clientMap.set(a.clientId, current);
    });

    const clients = Array.from(clientMap.values());
    const repeatClients = clients.filter(c => c.visitCount > 1);

    // Simple math for forecast
    const repeatRate = clients.length > 0 ? (repeatClients.length / clients.length) * 100 : 0;
    const customersExpectedNextMonth = Math.ceil(repeatClients.length * 0.85); // Assume 85% return rate for repeaters
    const avgLifetimeValue = clients.length > 0 ? clients.reduce((s, c) => s + c.totalRevenue, 0) / clients.length : 0;
    const estimatedRevenue = customersExpectedNextMonth * avgLifetimeValue;

    // Set expected next visit for top repeaters
    repeatClients.forEach(c => {
      const nextDate = new Date(c.lastVisit);
      nextDate.setDate(nextDate.getDate() + 45); // Prediction: return every 45 days
      c.expectedNextVisit = nextDate.toISOString();
    });

    return {
      customersExpectedNextMonth,
      estimatedRevenue,
      repeatRate,
      customers: repeatClients.sort((a, b) => b.visitCount - a.visitCount),
      period: { startDate: query.startDate, endDate: query.endDate }
    };
  }

  async getClinicClients(
    userId: string,
    userRole: string,
    query: { search?: string; limit?: number; offset?: number; clinicId?: string },
  ): Promise<any> {
    let baseQuery = this.appointmentsRepository.createQueryBuilder('appointment')
      .select([
        'appointment.clientId',
        'client.firstName as firstName',
        'client.lastName as lastName',
        'client.email as clientEmail',
        'client.phone as clientPhone',
        'client.createdAt as createdAt',
        'client.isBeautyDoctorsMember as isBeautyDoctorsMember',
        'client.invitationSentAt as invitationSentAt',
        'client.emailBounced as emailBounced',
        'client.emailBouncedAt as emailBouncedAt',
        'client.emailBounceReason as emailBounceReason',
        'client.emailBounceType as emailBounceType',
        'COUNT(appointment.id) as totalVisits',
        'SUM(appointment.totalAmount) as totalSpent',
        'MAX(appointment.startTime) as lastVisit',
      ])
      .leftJoin('appointment.client', 'client')
      .groupBy('appointment.clientId, client.firstName, client.lastName, client.email, client.phone, client.createdAt, client.isBeautyDoctorsMember, client.invitationSentAt, client.emailBounced, client.emailBouncedAt, client.emailBounceReason, client.emailBounceType');

    // Filter clients based on user role and clinical association
    const normalizedRole = String(userRole || '').toLowerCase();
    if (normalizedRole === 'admin' || normalizedRole === 'super_admin') {
      // Admins and SUPER_ADMINs see all (or a selected clinic).
      baseQuery.where('1=1');
      if (query.clinicId) {
        baseQuery.andWhere('appointment.clinicId = :clinicId', { clinicId: query.clinicId });
      }
    } else if (normalizedRole === 'clinic_owner' || normalizedRole === 'secretariat' || normalizedRole === 'doctor') {
      const clinicIds = await this.clinicIdsForAccount(userId, normalizedRole);

      if (clinicIds.length > 0) {
        const scopedIds = query.clinicId
          ? clinicIds.filter((id) => id === query.clinicId)
          : clinicIds;
        if (scopedIds.length > 0) {
          baseQuery = baseQuery.leftJoin('appointment.clinic', 'clinic')
            .where('(appointment.clinicId IN (:...clinicIds) OR appointment.providerId = :userId)', { clinicIds: scopedIds, userId });
        } else {
          baseQuery = baseQuery.where('1=0');
        }
      } else {
        // Fallback: If no clinic assigned, only show their own
        baseQuery = baseQuery.where('appointment.providerId = :userId', { userId });
      }
    } else if (normalizedRole === 'manager' && query.clinicId) {
      baseQuery = baseQuery.andWhere('appointment.clinicId = :clinicId', { clinicId: query.clinicId });
    } else {
      // For salespeople and others, only show those where they are provider or involved
      baseQuery = baseQuery.where('appointment.providerId = :userId', { userId });
    }

    if (query.search) {
      baseQuery = baseQuery.andWhere(
        '(CONCAT(client.firstName, \' \', client.lastName) ILIKE :search OR client.email ILIKE :search OR ' + foldedNameMatch('client.firstName', 'client.lastName', ':search') + ')',
        { search: `%${query.search}%` }
      );
    }

    // Capture the full result set size BEFORE paginating so `total` reflects the real count,
    // not just the current page length.
    const countQuery = baseQuery.clone();

    if (query.limit) {
      baseQuery = baseQuery.limit(query.limit);
    }

    if (query.offset) {
      baseQuery = baseQuery.offset(query.offset);
    }

    const [clients, allRows] = await Promise.all([
      baseQuery.getRawMany(),
      countQuery.getRawMany(),
    ]);

    return {
      clients,
      total: allRows.length,
      limit: query.limit || clients.length,
      offset: query.offset || 0,
    };
  }

  async getClientDetails(
    clientId: string,
    userId: string,
    userRole: string,
  ): Promise<any> {
    // Get client appointments and details
    let baseQuery = this.appointmentsRepository.createQueryBuilder('appointment')
      .leftJoinAndSelect('appointment.clinic', 'clinic')
      .leftJoinAndSelect('appointment.service', 'service')
      .leftJoinAndSelect('service.treatment', 'treatment')
      .leftJoinAndSelect('appointment.provider', 'provider')
      .leftJoinAndSelect('appointment.executedBy', 'executedBy')
      .leftJoinAndSelect('appointment.client', 'client')
      .where('appointment.clientId = :clientId', { clientId });

    if (userRole === 'admin' || userRole === 'SUPER_ADMIN') {
      // Admins and SuperAdmins have access to all clients
    } else if (userRole === 'clinic_owner' || userRole === 'secretariat' || userRole === 'doctor') {
      const user = await this.usersRepository.findOne({
        where: { id: userId },
        relations: ['ownedClinics'],
      });

      if (!user) {
        throw new NotFoundException('User not found');
      }

      const clinicIds: string[] = (user.ownedClinics || []).map(c => c.id);
      if (user.assignedClinicId && !clinicIds.includes(user.assignedClinicId)) {
        clinicIds.push(user.assignedClinicId);
      }

      try {
        const ownershipRepo = this.usersRepository.manager.getRepository('clinic_ownership');
        const ownerships = await ownershipRepo.find({ where: { ownerUserId: userId } });
        ownerships.forEach((o: any) => {
          if (o.clinicId && !clinicIds.includes(o.clinicId)) clinicIds.push(o.clinicId);
        });

        const agentAccessRepo = this.usersRepository.manager.getRepository('agent_clinic_access');
        const agentAccess = await agentAccessRepo.find({ where: { agentUserId: userId } });
        agentAccess.forEach((a: any) => {
          if (a.clinicId && !clinicIds.includes(a.clinicId)) clinicIds.push(a.clinicId);
        });
      } catch (e) {}

      if (clinicIds.length > 0) {
        baseQuery = baseQuery.andWhere(
          '(appointment.clinicId IN (:...clinicIds) OR appointment.providerId = :userId)',
          { clinicIds, userId },
        );
      } else {
        baseQuery = baseQuery.andWhere('appointment.providerId = :userId', { userId });
      }
    } else if (userRole === 'manager') {
      // Managers can view all client details
    } else {
      baseQuery = baseQuery.andWhere('appointment.providerId = :userId', { userId });
    }

    const appointments = await baseQuery.orderBy('appointment.startTime', 'DESC').getMany();

    let client = appointments[0]?.client;
    if (!client) {
      client = await this.usersRepository.findOne({ where: { id: clientId } });
    }

    if (!client) {
      throw new NotFoundException('Client not found or access denied');
    }

    const displayCtx = await loadAppointmentDisplayContext(appointments, this.servicesRepository, this.usersRepository);
    const revenueFilters = await this.resolveRevenueScope(userId, userRole, {});
    const totalSpent = await getPaidRevenueTotal(this.appointmentsRepository.manager, {
      ...revenueFilters,
      clientId,
    });

    return {
      client: {
        id: client.id,
        firstName: client.firstName,
        lastName: client.lastName,
        name: `${client.firstName || ''} ${client.lastName || ''}`.trim() || client.email,
        email: client.email,
        phone: client.phone,
      },
      appointments: appointments.map(apt => {
        const treatments = appointmentTreatments(apt, displayCtx);
        const doctor = appointmentDoctor(apt, displayCtx);
        return {
        id: apt.id,
        // All treatments of the appointment (QA #66), e.g. 'A + B'
        serviceName: treatments.treatmentLabel || 'Treatment',
        treatmentNames: treatments.treatmentNames,
        additionalServices: treatments.additionalServices,
        durationMinutes: treatments.durationMinutes,
        // The real doctor of THIS appointment (QA #34); never an owner/secretary/sales account.
        providerName: doctor?.name || null,
        doctorId: doctor?.id || null,
        startTime: apt.startTime,
        endTime: apt.endTime,
        clinicName: apt.clinic?.name || null,
        status: apt.status,
        totalAmount: apt.totalAmount,
        paymentMethod: apt.paymentMethod,
        };
      }),
      summary: {
        totalVisits: appointments.length,
        totalSpent,
        lastVisit: appointments[0]?.startTime || null,
      },
    };
  }

  async rescheduleAppointment(
    appointmentId: string,
    userId: string,
    userRole: string,
    newStartTime: Date,
    newEndTime: Date,
    reason?: string,
  ): Promise<Appointment> {
    const appointment = await this.findAppointmentForClinic(appointmentId, userId, userRole);
    if (this.isAppointmentCompleted(appointment)) {
      throw new BadRequestException('Completed appointments are locked and cannot be rescheduled.');
    }

    // Respect explicitly provided valid newEndTime; fall back to service/existing duration only when missing/invalid.
    const explicitClinicRescheduleEnd = this.parseValidEndTime(newStartTime, newEndTime);
    if (explicitClinicRescheduleEnd) {
      newEndTime = explicitClinicRescheduleEnd;
    } else {
      const durationMinutes = await this.computeServicesDuration([appointment.serviceId, ...(appointment.additionalServiceIds || [])]);
      const fallbackMs = durationMinutes > 0
        ? durationMinutes * 60000
        : Math.max(60000, new Date(appointment.endTime).getTime() - new Date(appointment.startTime).getTime());
      newEndTime = new Date(newStartTime.getTime() + fallbackMs);
    }

    // Same checks as on create (opening hours, closing time, blocks, overlaps, past times).
    await this.assertSlotBookable({
      clinicId: appointment.clinicId,
      providerId: appointment.providerId,
      representativeId: appointment.representativeId,
      startTime: newStartTime,
      endTime: newEndTime,
      excludeAppointmentId: appointmentId,
      actorRole: userRole,
    });

    const oldStartTime = appointment.startTime;
    const oldEndTime = appointment.endTime;
    appointment.startTime = newStartTime;
    appointment.endTime = newEndTime;

    if (reason && reason.trim()) {
      appointment.rescheduleReason = reason.trim();
    }

    const updatedAppointment = await this.appointmentsRepository.save(appointment);
    const fullAppointment = await this.findById(updatedAppointment.id);

    this.eventEmitter.emit(APPOINTMENT_NOTIFY_EVENT, {
      kind: 'changed',
      appointmentId: fullAppointment.id,
      actorId: userId,
      previous: { startTime: oldStartTime },
    });

    // Emit event for notifications
    this.eventEmitter.emit('appointment.rescheduled', {
      appointment: fullAppointment,
      oldStartTime,
      oldEndTime,
      newStartTime: fullAppointment.startTime,
      newEndTime: fullAppointment.endTime,
      oldClinicId: fullAppointment.clinicId,
      newClinicId: fullAppointment.clinicId,
      reason,
      rescheduledById: userId,
    });

    return fullAppointment;
  }

  async findAppointmentsInRange(startDate: Date, endDate: Date, status?: AppointmentStatus): Promise<Appointment[]> {
    const where: any = {
      startTime: Between(startDate, endDate),
    };
    if (status) {
      where.status = status;
    }
    return this.appointmentsRepository.find({
      where,
      relations: ['client', 'clinic', 'service', 'service.treatment', 'provider'],
    });
  }

  /**
   * Global calendar view for Admin/Sales with clinic privacy logic.
   * - Admin / Sales: see all clinics, but clinic-only clients are masked as Blocked Time.
   * - Clinic staff (owner/secretariat/doctor): see full details for their clinics.
   */
  async getGlobalCalendarAppointments(
    userId: string,
    userRole: string,
    query: { startDate: string; endDate: string; clinicId?: string; providerId?: string },
  ): Promise<any[]> {
    const startDate = new Date(query.startDate);
    const endDate = new Date(query.endDate);

    const qb = this.appointmentsRepository
      .createQueryBuilder('appointment')
      .leftJoinAndSelect('appointment.clinic', 'clinic')
      .leftJoinAndSelect('appointment.service', 'service')
      .leftJoinAndSelect('service.treatment', 'treatment')
      .leftJoinAndSelect('appointment.provider', 'provider')
      .leftJoinAndSelect('appointment.client', 'client')
      .leftJoinAndSelect('client.customerRecords', 'customerRecords')
      .where('appointment.startTime BETWEEN :start AND :end', { start: startDate, end: endDate });

    if (query.clinicId) {
      qb.andWhere('appointment.clinicId = :clinicId', { clinicId: query.clinicId });
    }

    if (query.providerId) {
      qb.andWhere('appointment.providerId = :providerId', { providerId: query.providerId });
    }

    // For clinic roles, restrict to their clinics only
    if (userRole === UserRole.CLINIC_OWNER || userRole === UserRole.SECRETARIAT || userRole === UserRole.DOCTOR) {
      const user = await this.usersRepository.findOne({
        where: { id: userId },
        relations: ['ownedClinics'],
      });

      if (!user) {
        throw new NotFoundException('User not found');
      }

      const clinicIds = (user.ownedClinics || []).map(c => c.id);
      if ((user as any).assignedClinicId) {
        clinicIds.push((user as any).assignedClinicId);
      }

      if (clinicIds.length > 0) {
        qb.andWhere('appointment.clinicId IN (:...clinicIds)', { clinicIds });
      }
    }

    const appointments = await qb.orderBy('appointment.startTime', 'ASC').getMany();

    const blockedQb = this.blockedTimeSlotsRepository
      .createQueryBuilder('blocked')
      .leftJoinAndSelect('blocked.provider', 'provider')
      .leftJoinAndSelect('blocked.clinic', 'clinic')
      .where('blocked.startTime BETWEEN :start AND :end', { start: startDate, end: endDate });

    if (query.clinicId) {
      blockedQb.andWhere('blocked.clinicId = :clinicId', { clinicId: query.clinicId });
    }

    if (query.providerId) {
      blockedQb.andWhere('blocked.providerId = :providerId', { providerId: query.providerId });
    }

    if (userRole === UserRole.CLINIC_OWNER || userRole === UserRole.SECRETARIAT || userRole === UserRole.DOCTOR) {
      const user = await this.usersRepository.findOne({
        where: { id: userId },
        relations: ['ownedClinics'],
      });

      if (user) {
        const clinicIds = (user.ownedClinics || []).map(c => c.id);
        if ((user as any).assignedClinicId) {
          clinicIds.push((user as any).assignedClinicId);
        }

        if (clinicIds.length > 0) {
          blockedQb.andWhere('blocked.clinicId IN (:...clinicIds)', { clinicIds });
        }
      }
    }

    const blockedSlots = await blockedQb.orderBy('blocked.startTime', 'ASC').getMany();

    const mappedAppointments = appointments.map((apt) => {
      const serviceName = apt.service?.treatment?.name || 'Appointment';
      const providerName = apt.provider
        ? `${apt.provider.firstName} ${apt.provider.lastName}`
        : 'Professional';

      // BeautyDoctors client heuristic:
      // - appointmentSource from platform
      // - OR client has any customer record
      const isBeautyDoctorsClient =
        apt.appointmentSource === 'platform_broker' ||
        !!(apt.client as any)?.customerRecords?.length;

      // Admin / Super Admin / Salesperson privacy masking for clinic-only clients
      const isAdminLike =
        userRole === UserRole.ADMIN ||
        userRole === UserRole.SUPER_ADMIN ||
        userRole === UserRole.SALESPERSON;

      if (isAdminLike && !isBeautyDoctorsClient) {
        // Show as busy time only
        return {
          id: apt.id,
          clinicId: apt.clinicId,
          clinicTimezone: apt.clinic?.timezone || null,
          providerId: apt.providerId,
          startTime: apt.startTime,
          endTime: apt.endTime,
          status: 'BLOCKED',
          isBlocked: true,
          isMaskedPrivate: true,
          isBeautyDoctorsClient: false,
          displayName: 'Busy',
          serviceName: 'Busy',
          providerName,
        };
      }

      // Full details (include serviceId for reschedule/actions)
      return {
        id: apt.id,
        clinicId: apt.clinicId,
        clinicTimezone: apt.clinic?.timezone || null,
        serviceId: apt.serviceId,
        providerId: apt.providerId,
        clientId: apt.clientId,
        startTime: apt.startTime,
        endTime: apt.endTime,
        status: apt.status,
        isBlocked: false,
        isBeautyDoctorsClient,
        serviceName,
        providerName,
        clientName: apt.client
          ? `${apt.client.firstName} ${apt.client.lastName}`
          : apt.clientDetails?.fullName || 'Client',
      };
    });

    const mappedBlockedSlots = blockedSlots.map((slot) => {
      const providerName = slot.provider
        ? `${slot.provider.firstName} ${slot.provider.lastName}`
        : 'Professional';

      return {
        id: slot.id,
        clinicId: slot.clinicId,
        providerId: slot.providerId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        status: 'blocked',
        isBlocked: true,
        isBeautyDoctorsClient: false,
        displayName: 'Blocked',
        serviceName: 'Blocked',
        providerName,
        clientName: '',
      };
    });

    return [...mappedAppointments, ...mappedBlockedSlots];
  }
}
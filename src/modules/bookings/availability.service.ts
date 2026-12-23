import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
// Riverside: missing ForbiddenException import.
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, MoreThan, LessThan, In, Not, IsNull } from 'typeorm';
import { Appointment } from './entities/appointment.entity';
import { AppointmentHold } from './entities/appointment-hold.entity';
import { BlockedTimeSlot } from './entities/blocked-time-slot.entity';
import { peakRoomsInUse } from '../../common/utils/room-occupancy.util';
import { ClinicsService } from '../clinics/clinics.service';
import { AppointmentStatus } from '../../common/enums/appointment-status.enum';
import { fromZonedTime } from 'date-fns-tz';
import { User } from '../users/entities/user.entity';


@Injectable()
export class AvailabilityService {
  constructor(
    @InjectRepository(Appointment)
    private appointmentsRepository: Repository<Appointment>,
    @InjectRepository(AppointmentHold)
    private holdsRepository: Repository<AppointmentHold>,
    @InjectRepository(BlockedTimeSlot)
    private blockedTimeSlotsRepository: Repository<BlockedTimeSlot>,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    private clinicsService: ClinicsService,
    private eventEmitter: EventEmitter2,
  ) { }

  /**
   * Calculates real-time bookable appointment slots for clinic services.
   * Algorithm Steps:
   * 1. Resolves clinic local timezone and weekly business hours.
   * 2. Aggregates total treatment duration across multiple selected services.
   * 3. Retrieves eligible doctors/providers for the clinic.
   * 4. Excludes collisions against Confirmed Appointments, Active Holds (<15m), and Blocked Slots.
   * 5. Slices open time windows into continuous candidate slot intervals.
   */
  async getAvailableSlots(
    clinicId: string,
    serviceId: string | string[],
    providerId?: string | null,
    date?: string,
    allowPast = false,
    excludeAppointmentId?: string | null,
    durationMinutesOverride?: number | null,
  ): Promise<{ slots: any[]; count: number; slotIntervalMinutes?: number; reason?: string; debug?: any }> {
    const log = (msg: string, data?: any) => {
      if (process.env.NODE_ENV !== 'production') {
        console.log(msg, data ?? '');
      }
    };

    const serviceIds = Array.isArray(serviceId) ? serviceId : [serviceId];
    log('🔵 Availability Request:', { clinicId, serviceIds, providerId, date, durationMinutesOverride });

    try {
      // Validate required parameters
      if (!clinicId || serviceIds.length === 0) {
        throw new BadRequestException('Clinic ID and at least one Service ID are required');
      }

      // Default to today if no date provided
      const targetDate = date || new Date().toISOString().split('T')[0];
      log('🔵 Using date:', targetDate);

      const clinic = await this.clinicsService.findById(clinicId);
      if (!clinic) {
        throw new NotFoundException('Clinic not found');
      }

      const maxRooms = Math.max(1, Number((clinic as any).treatmentRooms) || 1);
      const rawInterval = Number((clinic as any).slotIntervalMinutes);
      const slotIntervalMinutes =
        Number.isFinite(rawInterval) && rawInterval >= 5 && rawInterval <= 120
          ? Math.round(rawInterval)
          : 30;
      log('🔵 Clinic:', { name: clinic.name, maxRooms, slotIntervalMinutes });

      const allServices = await this.clinicsService.findServices(clinicId);
      if (!allServices || allServices.length === 0) {
        throw new NotFoundException('No services found for this clinic');
      }

      const services = allServices.filter(s => serviceIds.includes(s.id));
      if (services.length === 0) {
        throw new NotFoundException(`No matching services found for clinic ${clinicId}`);
      }

      const serviceDurationMinutes = services.reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);
      const parsedOverride = durationMinutesOverride != null ? Number(durationMinutesOverride) : NaN;
      const totalDurationMinutes =
        Number.isFinite(parsedOverride) && parsedOverride >= 5 && parsedOverride <= 720
          ? Math.round(parsedOverride)
          : serviceDurationMinutes;
      log('🔵 Total duration:', { totalDurationMinutes, serviceDurationMinutes, durationMinutesOverride });

      const rawTz = clinic.timezone;
      // Same fallback as the booking checks (assertSlotBookable): business time is Europe/Athens
      const timezone = (rawTz && rawTz !== 'null' && rawTz.trim() !== '') ? rawTz : 'Europe/Athens';
      log('🔵 Using timezone:', timezone);

      // Create date objects for start and end of day respecting timezone
      const startOfDay = fromZonedTime(`${targetDate}T00:00:00`, timezone);
      const endOfDay = fromZonedTime(`${targetDate}T23:59:59.999`, timezone);

      // Get business hours for the day
      const targetDateObj = new Date(targetDate + 'T00:00:00Z');
      const daysOfWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const dayOfWeek = daysOfWeek[targetDateObj.getUTCDay()];
      const businessHours = clinic.businessHours?.[dayOfWeek];

      log('🔵 Day of week:', dayOfWeek);
      log('🔵 Business hours for ' + dayOfWeek + ':', businessHours);
      log('🔵 All business hours:', clinic.businessHours);

      if (!businessHours) {
        console.log('⚠️ No business hours configured for', dayOfWeek);
        return {
          slots: [],
          count: 0,
          reason: `No business hours configured for ${dayOfWeek}`,
          debug: { dayOfWeek, hasBusinessHours: !!clinic.businessHours }
        };
      }

      // Check if clinic is open
      if (businessHours.isOpen === false) {
        console.log('⚠️ Clinic is closed on', dayOfWeek);
        return {
          slots: [],
          count: 0,
          reason: `Clinic is closed on ${dayOfWeek}`,
          debug: { dayOfWeek, businessHours }
        };
      }

      // Validate business hours have open and close times
      if (!businessHours.open || !businessHours.close) {
        log('⚠️ Business hours missing open/close times for ' + dayOfWeek, null);
        return {
          slots: [],
          count: 0,
          reason: `Business hours missing open/close times for ${dayOfWeek}`,
          debug: { dayOfWeek, businessHours }
        };
      }

      log(`✅ Clinic is open on ${dayOfWeek} from ${businessHours.open} to ${businessHours.close}`, null);

      // Get all providers for this clinic
      const providers = providerId
        ? await this.usersRepository.find({ where: { id: providerId } })
        : await this.clinicsService.getClinicProviders(clinicId);

      if (!providers || providers.length === 0) {
        log('⚠️ No providers found for clinic ' + clinicId);
        return {
          slots: [],
          count: 0,
          reason: 'No doctors or practitioners available at this clinic yet.',
        };
      }

      log(`🔵 Checking availability for ${providers.length} providers`);

      // Get existing appointments for ALL relevant providers
      const appointmentWhere: any = {
        clinicId,
        startTime: Between(startOfDay, endOfDay),
        status: In([
          AppointmentStatus.CONFIRMED,
          AppointmentStatus.PENDING,
          AppointmentStatus.PENDING_PAYMENT,
          AppointmentStatus.ARRIVED,
          AppointmentStatus.IN_PROGRESS,
          'pending' as any,
          'confirmed' as any,
        ]),
      };

      if (excludeAppointmentId) {
        appointmentWhere.id = Not(excludeAppointmentId);
      }

      const existingAppointments = await this.appointmentsRepository.find({
        where: appointmentWhere,
      });

      // Get active holds
      const activeHolds = await this.holdsRepository.find({
        where: {
          clinicId,
          startTime: Between(startOfDay, endOfDay),
          expiresAt: MoreThan(new Date()),
        },
      });

      // Get blocked time slots (clinic-wide and provider-specific).
      // Overlap test (not just "starts today") so a block that began earlier, e.g. a
      // Google Calendar busy event imported as a clinic-wide block, still blocks slots.
      const blockedSlots = await this.blockedTimeSlotsRepository.find({
        where: {
          clinicId,
          startTime: LessThan(endOfDay),
          endTime: MoreThan(startOfDay),
        },
      });

      // Generate available slots
      const slots = [];

      // Parse business hours
      const [openHour, openMinute] = businessHours.open.split(':').map(Number);
      const [closeHour, closeMinute] = businessHours.close.split(':').map(Number);

      // Construct ISO string for local time in clinic's timezone, then convert to UTC Date
      const fmt = (n: number) => n.toString().padStart(2, '0');
      const openTime = fromZonedTime(`${targetDate}T${fmt(openHour)}:${fmt(openMinute)}:00`, timezone);
      const closeTime = fromZonedTime(`${targetDate}T${fmt(closeHour)}:${fmt(closeMinute)}:00`, timezone);

      const now = new Date();
      let currentSlot = new Date(openTime);
      let slotCount = 0;

      // Group existing data by providerId for faster lookup
      const groupById = (items: any[]) => items.reduce((acc, item) => {
        const pid = item.providerId || 'clinic';
        if (!acc[pid]) acc[pid] = [];
        acc[pid].push(item);
        return acc;
      }, {} as Record<string, any[]>);

      const aptsByProvider = groupById(existingAppointments);
      const holdsByProvider = groupById(activeHolds);
      const blocksByProvider = groupById(blockedSlots);

      // Generate slots in 30-minute intervals
      while (currentSlot.getTime() + (totalDurationMinutes * 60000) <= closeTime.getTime()) {
        slotCount++;
        const slotStart = new Date(currentSlot);
        const slotEnd = new Date(currentSlot.getTime() + (totalDurationMinutes * 60000));

        if (allowPast || slotStart >= now) {
          // 1. Blocks without a provider: one marked "whole clinic" closes every room; any other
          //    takes ONE treatment room, like an appointment.
          const overlappingClinicBlocks = (blocksByProvider['clinic'] || []).filter(block =>
            slotStart < new Date(block.endTime) && slotEnd > new Date(block.startTime)
          );
          const hasClinicWideBlock = overlappingClinicBlocks.some(block => block.wholeClinic);

          // 2. Rooms in use at the busiest moment of [slotStart, slotEnd): bookings + holds +
          //    one-room blocks. (A plain count of overlapping items would call two visits that
          //    follow each other in the same room "two rooms taken".)
          const totalClinicOccupancy = peakRoomsInUse(
            [...existingAppointments, ...activeHolds, ...overlappingClinicBlocks],
            slotStart,
            slotEnd,
          );
          const hasRoomCapacity = !hasClinicWideBlock && totalClinicOccupancy < maxRooms;

          // 3. Find WHICH providers are individually free for this specific slot
          const availableProviders = hasRoomCapacity
            ? providers.filter(provider => {
                const pid = provider.id;

                // Provider-specific appointments
                const hasApt = (aptsByProvider[pid] || []).some(apt =>
                  slotStart < new Date(apt.endTime) && slotEnd > new Date(apt.startTime)
                );
                if (hasApt) return false;

                // Provider-specific holds
                const hasHold = (holdsByProvider[pid] || []).some(hold =>
                  slotStart < new Date(hold.endTime) && slotEnd > new Date(hold.startTime)
                );
                if (hasHold) return false;

                // Provider-specific blocks (clinic-wide blocks already checked above)
                const hasBlock = (blocksByProvider[pid] || []).some(block =>
                  slotStart < new Date(block.endTime) && slotEnd > new Date(block.startTime)
                );
                if (hasBlock) return false;

                return true;
              })
            : [];

          // A slot is available when:
          // - A specific provider was requested: room capacity is available AND that provider is free.
          // - No specific provider was requested: room capacity is available (up to clinic.treatmentRooms
          //   simultaneous appointments, even if the clinic has fewer distinct provider user rows than rooms).
          const isSlotAvailable = providerId
            ? hasRoomCapacity && availableProviders.length > 0
            : hasRoomCapacity;

            // Always format display time for the slot
            let startTimeDisplay: string;
            try {
              startTimeDisplay = slotStart.toLocaleTimeString('en-GB', { 
                hour: '2-digit', 
                minute: '2-digit',
                hour12: false,
                timeZone: timezone 
              });
            } catch (e) {
              log('⚠️ Invalid timezone for toLocaleTimeString, falling back to Europe/Athens:', timezone);
              startTimeDisplay = slotStart.toLocaleTimeString('en-GB', { 
                hour: '2-digit', 
                minute: '2-digit',
                hour12: false,
                timeZone: 'Europe/Athens'
              });
            }

            if (isSlotAvailable) {
              // Pick a free provider if one exists; otherwise keep providerId null so a multi-room
              // clinic with 1 registered owner/doctor can still book room #2 without double-booking that doctor.
              const chosenProvider = availableProviders[0] || null;

              slots.push({
                startTime: slotStart.toISOString(),
                startTimeDisplay,
                endTime: slotEnd.toISOString(),
                available: true,
                remainingRooms: Math.max(0, maxRooms - totalClinicOccupancy),
                providerId: chosenProvider ? chosenProvider.id : null,
                providerName: chosenProvider ? `${chosenProvider.firstName} ${chosenProvider.lastName}` : null,
              });
            } else {
              // Time slot is completely booked/blocked
              slots.push({
                startTime: slotStart.toISOString(),
                startTimeDisplay,
                endTime: slotEnd.toISOString(),
                available: false,
                providerId: null,
                providerName: null,
                reason: 'booked'
              });
            }
        }

        // Advance to next slot using clinic's configured interval (default 30 min, e.g. 15 min)
        currentSlot.setTime(currentSlot.getTime() + (slotIntervalMinutes * 60000));
      }

      let reason: string | undefined;
      if (slots.length === 0) {
        const firstSlotTime = openTime;
        const allPast = slotCount > 0 && firstSlotTime < now && closeTime < now;

        if (slotCount === 0) {
          reason = `Service duration (${totalDurationMinutes} min) is too long for the available time window (${businessHours.open} - ${businessHours.close})`;
        } else if (allPast) {
          reason = 'All available slots are in the past. Please select a future date.';
        } else {
          reason = 'No doctors are available for the selected date. They might be fully booked or out of office.';
        }
      }
      log(`✅ Found ${slots.length} slots for clinic: ${clinic.name}`);

      return {
        slots,
        count: slots.length,
        slotIntervalMinutes,
        reason: slots.length === 0 ? reason : undefined,
        debug: slots.length === 0 ? {
          totalSlotsChecked: slotCount,
          existingAppointments: existingAppointments.length,
          activeHolds: activeHolds.length,
          blockedSlots: blockedSlots.length,
          businessHours: {
            open: businessHours.open,
            close: businessHours.close,
            isOpen: businessHours.isOpen,
          },
          serviceDuration: totalDurationMinutes,
          date: targetDate,
          dayOfWeek,
          openTime: openTime.toISOString(),
          closeTime: closeTime.toISOString(),
          currentTime: new Date().toISOString(),
        } : undefined,
      };
    } catch (error: any) {
      log('❌ Error in getAvailableSlots:', {
        message: error.message,
        stack: error.stack,
        details: error
      });
      throw error;
    }
  }

  /**
   * Which days of a month can be booked for the given services: one answer per day, taken from
   * getAvailableSlots itself, so a day is "available" here exactly when the slot list of that
   * day shows at least one free time (business hours, whole-clinic and room blocks, bookings,
   * holds and past times all count). Days before today (clinic time) are not available.
   */
  // Public and heavy (one slot calculation per day): identical requests share one short-lived answer.
  private monthAvailabilityCache = new Map<string, { at: number; value: Promise<{ month: string; days: Record<string, boolean>; firstAvailable: string | null }> }>();

  async getMonthAvailability(
    clinicId: string,
    serviceId: string | string[],
    month: string,
    providerId?: string | null,
  ): Promise<{ month: string; days: Record<string, boolean>; firstAvailable: string | null }> {
    if (!clinicId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) {
      throw new BadRequestException('clinicId and month (YYYY-MM) are required');
    }
    // Only this month up to a year ahead is ever shown by the booking calendar.
    const nowMonth = new Date().toISOString().slice(0, 7);
    const maxDate = new Date();
    maxDate.setUTCMonth(maxDate.getUTCMonth() + 13);
    if (month < nowMonth || month > maxDate.toISOString().slice(0, 7)) {
      return { month, days: {}, firstAvailable: null };
    }
    const key = [clinicId, ([] as string[]).concat(serviceId || []).join(','), month, providerId || ''].join('|');
    const now = Date.now();
    const hit = this.monthAvailabilityCache.get(key);
    if (hit && now - hit.at < 45_000) return hit.value;
    if (this.monthAvailabilityCache.size > 500) this.monthAvailabilityCache.clear();
    const value = this.computeMonthAvailability(clinicId, serviceId, month, providerId);
    this.monthAvailabilityCache.set(key, { at: now, value });
    value.catch(() => this.monthAvailabilityCache.delete(key));
    return value;
  }

  private async computeMonthAvailability(
    clinicId: string,
    serviceId: string | string[],
    month: string,
    providerId?: string | null,
  ): Promise<{ month: string; days: Record<string, boolean>; firstAvailable: string | null }> {
    const clinic = await this.clinicsService.findById(clinicId);
    if (!clinic) throw new NotFoundException('Clinic not found');
    const rawTz = clinic.timezone;
    const timezone = (rawTz && rawTz !== 'null' && rawTz.trim() !== '') ? rawTz : 'Europe/Athens';
    let today: string;
    try {
      today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch {
      today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    }

    const [year, monthNumber] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const days: Record<string, boolean> = {};
    const toCheck: string[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${month}-${String(d).padStart(2, '0')}`;
      if (date < today) days[date] = false;
      else toCheck.push(date);
    }

    // A few days at a time: quick enough for the calendar, without a burst of queries.
    const CHUNK = 6;
    for (let i = 0; i < toCheck.length; i += CHUNK) {
      const chunk = toCheck.slice(i, i + CHUNK);
      const results = await Promise.all(
        chunk.map((date) =>
          this.getAvailableSlots(clinicId, serviceId, providerId || null, date)
            .then((r) => (r.slots || []).some((s: any) => s.available))
            .catch(() => false),
        ),
      );
      chunk.forEach((date, idx) => { days[date] = results[idx]; });
    }

    const firstAvailable = Object.keys(days).sort().find((date) => days[date]) || null;
    return { month, days, firstAvailable };
  }

  async getClinicAvailability(
    userId: string,
    userRole: string,
    query: any,
  ): Promise<any> {
    // Get clinic based on user role and query
    let clinic;
    
    if (query?.clinicId) {
      // If clinicId is provided, verify accessibility
      const accessibleClinics = await this.clinicsService.findAllByOwner(userId);
      clinic = accessibleClinics.find(c => c.id === query.clinicId);
      
      // Permissive roles for viewing any clinic
      if (!clinic && (userRole === 'admin' || userRole === 'SUPER_ADMIN' || userRole === 'salesperson' || userRole === 'manager')) {
          clinic = await this.clinicsService.findById(query.clinicId);
      }
    } else {
      // Default to the first accessible clinic
      const accessibleClinics = await this.clinicsService.findAllByOwner(userId);
      clinic = accessibleClinics.length > 0 ? accessibleClinics[0] : null;
    }

    if (!clinic) {
      throw new NotFoundException('Clinic not found or access denied');
    }

    // Get blocked time slots
    const blockedSlots = await this.blockedTimeSlotsRepository.find({
      where: { clinicId: clinic.id },
      relations: ['provider', 'blockedBy'],
    });

    // Return clinic availability settings
    return {
      clinicId: clinic.id,
      clinicName: clinic.name,
      timezone: clinic.timezone,
      slotIntervalMinutes: Number((clinic as any).slotIntervalMinutes) || 30,
      businessHours: clinic.businessHours,
      blockedDates: [], // This would come from a separate blocked dates entity
      blockedTimeSlots: blockedSlots.map(slot => ({
        id: slot.id,
        providerId: slot.providerId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        reason: slot.reason,
      })),
    };
  }

  async blockTimeSlot(
    clinicId: string,
    providerId: string | null,
    startTime: Date,
    endTime: Date,
    reason: string,
    blockedById: string,
    wholeClinicInput?: boolean | null,
  ): Promise<BlockedTimeSlot> {
    // Verify clinic exists
    const clinic = await this.clinicsService.findById(clinicId);
    if (!clinic) {
      throw new NotFoundException('Clinic not found');
    }
    if (!(startTime instanceof Date) || !(endTime instanceof Date) || isNaN(startTime.getTime()) || isNaN(endTime.getTime()) || endTime <= startTime) {
      throw new BadRequestException('Invalid block time range');
    }

    // Whole clinic only when asked for; a block of (almost) a full day is one by nature.
    const wholeClinic = !providerId && (
      wholeClinicInput === true ||
      (wholeClinicInput == null && endTime.getTime() - startTime.getTime() >= 20 * 60 * 60 * 1000)
    );

    if (providerId || wholeClinic) {
      // Check for conflicts with existing appointments
      const conflictingAppointment = await this.appointmentsRepository.findOne({
        where: {
          clinicId: clinic.id,
          providerId: providerId || undefined,
          startTime: Between(startTime, endTime),
          status: AppointmentStatus.CONFIRMED,
        },
      });

      if (conflictingAppointment) {
        throw new BadRequestException('Cannot block time slot with existing confirmed appointment');
      }
    } else {
      // A one-room block needs a free room for its whole duration.
      const maxRooms = Math.max(1, Number((clinic as any).treatmentRooms) || 1);
      const busiest = await this.maxRoomsInUse(clinic.id, startTime, endTime);
      if (busiest >= maxRooms) {
        throw new BadRequestException(
          maxRooms > 1
            ? 'Όλες οι αίθουσες είναι ήδη κατειλημμένες αυτή την ώρα. / All treatment rooms are already taken at this time.'
            : 'Υπάρχει ήδη ραντεβού ή αποκλεισμός αυτή την ώρα. / There is already an appointment or a block at this time.',
        );
      }
    }

    const blockedSlot = this.blockedTimeSlotsRepository.create({
      clinicId: clinic.id,
      providerId: providerId || null,
      wholeClinic,
      startTime,
      endTime,
      reason,
      blockedById,
    });

    const saved = await this.blockedTimeSlotsRepository.save(blockedSlot);
    this.eventEmitter.emit('blocked_slot.created', saved);
    return saved;
  }

  /**
   * Highest number of treatment rooms in use at the same moment inside [start, end):
   * active appointments plus blocks without a provider (a whole-clinic block counts as all).
   */
  private async maxRoomsInUse(clinicId: string, start: Date, end: Date, excludeBlockId?: string): Promise<number> {
    const apts = await this.appointmentsRepository.find({
      select: ['id', 'startTime', 'endTime'] as any,
      where: {
        clinicId,
        startTime: LessThan(end),
        endTime: MoreThan(start),
        status: In([
          AppointmentStatus.CONFIRMED,
          AppointmentStatus.PENDING,
          AppointmentStatus.PENDING_PAYMENT,
          AppointmentStatus.ARRIVED,
          AppointmentStatus.IN_PROGRESS,
        ]),
      },
    });
    const blocks = (await this.blockedTimeSlotsRepository.find({
      where: { clinicId, providerId: IsNull(), startTime: LessThan(end), endTime: MoreThan(start) },
    })).filter(b => b.id !== excludeBlockId);
    if (blocks.some(b => b.wholeClinic)) return Number.MAX_SAFE_INTEGER;

    const events: Array<[number, number]> = [];
    for (const item of [...apts, ...blocks]) {
      events.push([Math.max(new Date(item.startTime).getTime(), start.getTime()), 1]);
      events.push([Math.min(new Date(item.endTime).getTime(), end.getTime()), -1]);
    }
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]); // an end frees the room before a start takes it
    let inUse = 0;
    let busiest = 0;
    for (const [, delta] of events) {
      inUse += delta;
      if (inUse > busiest) busiest = inUse;
    }
    return busiest;
  }

  /**
   * True when the user works for the clinic: primary owner (clinics.ownerId), co-owner
   * (clinic_ownership), assigned staff (users.assignedClinicId) or, for secretariat, an
   * agent_clinic_access grant. Same rule as BookingsService.clinicIdsForAccount.
   */
  private async userWorksForClinic(userId: string, role: string, clinicId: string, clinicOwnerId?: string | null): Promise<boolean> {
    if (!userId || !clinicId) return false;
    if (clinicOwnerId && String(clinicOwnerId) === String(userId)) return true;

    const user = await this.usersRepository.findOne({ where: { id: userId }, select: ['id', 'assignedClinicId'] });
    if (user?.assignedClinicId && String(user.assignedClinicId) === String(clinicId)) return true;

    const manager = this.usersRepository.manager;
    if (role === 'clinic_owner') {
      const rows = await manager
        .query('SELECT 1 FROM clinic_ownership WHERE "clinicId" = $1 AND "ownerUserId" = $2 LIMIT 1', [clinicId, userId])
        .catch(() => []);
      if (rows?.length) return true;
    }
    if (role === 'secretariat') {
      const rows = await manager
        .query('SELECT 1 FROM agent_clinic_access WHERE "clinicId" = $1 AND "agentUserId" = $2 LIMIT 1', [clinicId, userId])
        .catch(() => []);
      if (rows?.length) return true;
    }
    return false;
  }

  /**
   * Who may change or remove a block: admin / super admin / manager, the user who created it,
   * and every clinic account of the block's clinic (all owners, doctors, secretariat).
   * Salespeople keep the access they already had.
   */
  private async assertCanManageBlock(blockedSlot: BlockedTimeSlot, userId: string, userRole: string, action: string): Promise<void> {
    const role = String(userRole || '').toLowerCase();
    if (role === 'admin' || role === 'super_admin' || role === 'manager') return;
    if (blockedSlot.blockedById && String(blockedSlot.blockedById) === String(userId)) return;
    if (role === 'salesperson') return;
    if (role === 'clinic_owner' || role === 'doctor' || role === 'secretariat') {
      if (await this.userWorksForClinic(userId, role, blockedSlot.clinicId, blockedSlot.clinic?.ownerId)) return;
    }
    throw new ForbiddenException(`Unauthorized to ${action} this time slot`);
  }

  async unblockTimeSlot(blockedSlotId: string, userId: string, userRole: string): Promise<void> {
    const blockedSlot = await this.blockedTimeSlotsRepository.findOne({
      where: { id: blockedSlotId },
      relations: ['clinic'],
    });

    if (!blockedSlot) {
      throw new NotFoundException('Blocked time slot not found');
    }

    // Admins, the creator of the block and every owner / doctor / secretariat of the clinic
    await this.assertCanManageBlock(blockedSlot, userId, userRole, 'unblock');

    const copy = { ...blockedSlot };
    await this.blockedTimeSlotsRepository.remove(blockedSlot);
    this.eventEmitter.emit('blocked_slot.deleted', copy);
  }

  async updateBlockedTimeSlot(
    blockedSlotId: string,
    updates: { wholeClinic?: boolean; startTime?: Date; endTime?: Date; reason?: string; providerId?: string | null },
    userId: string,
    userRole: string
  ): Promise<BlockedTimeSlot> {
    const blockedSlot = await this.blockedTimeSlotsRepository.findOne({
      where: { id: blockedSlotId },
      relations: ['clinic'],
    });

    if (!blockedSlot) {
      throw new NotFoundException('Blocked time slot not found');
    }

    // Same permission rule as unblocking
    await this.assertCanManageBlock(blockedSlot, userId, userRole, 'update');

    if (updates.startTime) blockedSlot.startTime = updates.startTime;
    if (updates.endTime) blockedSlot.endTime = updates.endTime;
    if (updates.reason) blockedSlot.reason = updates.reason;
    if (updates.providerId !== undefined) blockedSlot.providerId = updates.providerId;
    if (updates.wholeClinic !== undefined) blockedSlot.wholeClinic = !blockedSlot.providerId && updates.wholeClinic === true;

    const saved = await this.blockedTimeSlotsRepository.save(blockedSlot);
    this.eventEmitter.emit('blocked_slot.updated', saved);
    return saved;
  }

  async getBlockedTimeSlots(
    clinicId: string,
    providerId?: string | null,
    startDate?: Date,
    endDate?: Date,
  ): Promise<BlockedTimeSlot[]> {
    const queryBuilder = this.blockedTimeSlotsRepository.createQueryBuilder('blocked')
      .where('blocked.clinicId = :clinicId', { clinicId });

    if (providerId) {
      queryBuilder.andWhere(
        '(blocked.providerId = :providerId OR blocked.providerId IS NULL)',
        { providerId }
      );
    }
    // No provider filter: every block of the clinic (clinic-wide and per staff member), so the
    // calendars can show them and delete them by their real id.

    if (startDate && endDate) {
      queryBuilder.andWhere('blocked.startTime BETWEEN :startDate AND :endDate', {
        startDate,
        endDate,
      });
    }

    return queryBuilder.getMany();
  }
}







//     return new Response(JSON.stringify({ success: true, processed: results.length, results }), {
//       headers: { ...corsHeaders, 'Content-Type': 'application/json' }
//     });

//   } catch (error) {
//     console.error("🔥 FATAL ERROR:", error.message);
//     return new Response(JSON.stringify({ error: error.message }), {
//       status: 500,
//       headers: { ...corsHeaders, 'Content-Type': 'application/json' }
//     });
//   }
// });

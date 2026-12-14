import { useCallback } from 'react';
import type { ConflictInfo } from './types';

interface ConflictCheckParams {
  startTime: string;
  endTime: string;
  salesPersonId: string;
  clinicId: string;
  excludeAppointmentId?: string;
  treatmentRooms?: number;
}

export function useConflictDetection(
  appointments: any[],
  blockedSlots: any[],
) {
  const checkConflict = useCallback(
    (params: ConflictCheckParams): ConflictInfo => {
      const { startTime, endTime, salesPersonId, clinicId, excludeAppointmentId, treatmentRooms } = params;
      const newStart = new Date(startTime).getTime();
      const newEnd = new Date(endTime).getTime();
      const maxRooms = Math.max(1, Number(treatmentRooms) || 1);

      // 1. Check blocked slots. A block of this person, or one that closes the whole clinic,
      //    always conflicts; any other block without a person takes ONE treatment room.
      const roomItems: Array<[number, number]> = []; // [start, end] of everything taking a room
      for (const slot of blockedSlots) {
        const slotStart = new Date(slot.startTime).getTime();
        const slotEnd = new Date(slot.endTime).getTime();
        const slotClinic = slot.clinicId;
        const slotProvider = slot.providerId;

        const clinicMatch = !slotClinic || slotClinic === clinicId;
        const providerMatch = !slotProvider || slotProvider === salesPersonId;

        if (clinicMatch && providerMatch) {
          // Check overlap
          if (newStart < slotEnd && newEnd > slotStart) {
            if (!slotProvider && !slot.wholeClinic) {
              roomItems.push([slotStart, slotEnd]);
              continue;
            }
            return {
              hasConflict: true,
              message: `This time slot is blocked${slot.reason ? ` (${slot.reason})` : ''}. Please choose a different time.`,
            };
          }
        }
      }

      // 2. Check appointment conflicts respecting clinic.treatmentRooms capacity
      // Include masked "Busy" appointments (status = BLOCKED, isMaskedPrivate = true) so
      // salespeople can never book over another salesperson's or clinic's appointment.
      const activeStatuses = ['PENDING', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS'];
      const overlappingApts: any[] = [];
      for (const apt of appointments) {
        if (excludeAppointmentId && apt.id === excludeAppointmentId) continue;
        const st = String(apt.status || '').toUpperCase();
        const isActiveOrBusy = activeStatuses.includes(st) || (st === 'BLOCKED' && Boolean(apt.isMaskedPrivate));
        if (!isActiveOrBusy) continue;

        if (apt.clinicId !== clinicId) continue;

        const aptStart = new Date(apt.startTime).getTime();
        const aptEnd = new Date(apt.endTime).getTime();

        if (newStart < aptEnd && newEnd > aptStart) {
          overlappingApts.push(apt);
          roomItems.push([aptStart, aptEnd]);
        }
      }

      // Rooms in use at the busiest moment of the new appointment (not a plain count: two
      // visits one after the other in the same room need one room, not two).
      const events: Array<[number, number]> = [];
      for (const [s, e] of roomItems) {
        events.push([Math.max(s, newStart), 1], [Math.min(e, newEnd), -1]);
      }
      events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let inUse = 0;
      let peak = 0;
      for (const [, delta] of events) {
        inUse += delta;
        if (inUse > peak) peak = inUse;
      }

      if (peak >= maxRooms) {
        // GDPR: never show who holds the slot.
        return {
          hasConflict: true,
          message: 'This time is not available',
          conflictingAppointment: overlappingApts[0],
        };
      }

      return { hasConflict: false, message: '' };
    },
    [appointments, blockedSlots],
  );

  const isDateBlocked = useCallback(
    (date: Date, clinicId: string): boolean => {
      const dayStart = new Date(date);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(date);
      dayEnd.setHours(23, 59, 59, 999);

      const dayStartMs = dayStart.getTime();
      const dayEndMs = dayEnd.getTime();

      return blockedSlots.some(slot => {
        if (slot.clinicId && slot.clinicId !== clinicId) return false;
        const slotStart = new Date(slot.startTime).getTime();
        const slotEnd = new Date(slot.endTime).getTime();
        // Entire day is blocked if the slot covers the full day
        return slotStart <= dayStartMs && slotEnd >= dayEndMs;
      });
    },
    [blockedSlots],
  );

  return { checkConflict, isDateBlocked };
}

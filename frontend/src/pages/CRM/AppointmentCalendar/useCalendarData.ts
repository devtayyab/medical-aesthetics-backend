import { useState, useEffect, useCallback, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { format, startOfWeek, endOfWeek } from 'date-fns';
import { AppDispatch, RootState } from '@/store';
import { fetchClinicAppointments } from '@/store/slices/bookingSlice';
import { crmAPI, adminAPI } from '@/services/api';
import type { CalendarView, CalendarFilters, SalesPersonResource } from './types';

const sanitizeTz = (tz?: string | null): string => {
  if (!tz || tz === 'null' || tz.trim() === '') return 'Europe/Athens';
  // Invalid zone names also fall back to the platform timezone, never UTC.
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'Europe/Athens';
  }
};

export const getClinicLocalTime = (dateStr: string, timezone?: string) => {
  const d = new Date(dateStr);
  const tz = sanitizeTz(timezone);
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    });
    const parts = fmt.formatToParts(d);
    const hour = parseInt(parts.find(p => p.type === 'hour')?.value ?? '0', 10);
    const minute = parseInt(parts.find(p => p.type === 'minute')?.value ?? '0', 10);
    return { hour: isNaN(hour) ? 0 : hour, minute: isNaN(minute) ? 0 : minute };
  } catch {
    return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
  }
};

export const getClinicLocalDate = (dateStr: string, timezone?: string): string => {
  const d = new Date(dateStr);
  const tz = sanitizeTz(timezone);
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(d);
  } catch {
    return d.toISOString().split('T')[0];
  }
};

export const createClinicUTCDateTime = (localDate: Date, timeStr: string, timezone: string): Date => {
  const tz = sanitizeTz(timezone);
  const yyyy = localDate.getFullYear();
  const mm = String(localDate.getMonth() + 1).padStart(2, '0');
  const dd = String(localDate.getDate()).padStart(2, '0');
  const isoString = `${yyyy}-${mm}-${dd}T${timeStr}:00`;
  let guess = new Date(isoString + 'Z');
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23',
    });
    for (let i = 0; i < 4; i++) {
      const formatted = fmt.format(guess).replace(/, /g, 'T');
      const formattedDate = new Date(formatted + 'Z');
      const targetDate = new Date(isoString + 'Z');
      const diff = targetDate.getTime() - formattedDate.getTime();
      if (Math.abs(diff) < 1000) break;
      guess = new Date(guess.getTime() + diff);
    }
  } catch {
    guess = new Date(isoString + 'Z');
  }
  return guess;
};

interface UseCalendarDataOptions {
  viewDate: Date;
  viewMode: CalendarView;
  filters: CalendarFilters;
}

export function useCalendarData({ viewDate, viewMode, filters }: UseCalendarDataOptions) {
  const dispatch = useDispatch<AppDispatch>();
  const { appointments, isLoading } = useSelector((state: RootState) => state.booking);
  const { user } = useSelector((state: RootState) => state.auth);

  const [clinics, setClinics] = useState<any[]>([]);
  const [salespersons, setSalespersons] = useState<SalesPersonResource[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<any[]>([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);

  // Fetch clinics and salespersons once
  useEffect(() => {
    const fetchMeta = async () => {
      setIsLoadingMeta(true);
      try {
        const [clinicRes, spRes] = await Promise.all([
          crmAPI.getAccessibleClinics(),
          crmAPI.getSalespersons(),
        ]);
        const rawClinics = clinicRes.data || [];
        const sortedClinics = [...rawClinics].sort((a: any, b: any) =>
          (a.name || '').localeCompare(b.name || '', ['el', 'en'], { sensitivity: 'base' })
        );
        setClinics(sortedClinics);
        const spList = (spRes.data || [])
          .filter((sp: any) => sp.role === 'salesperson')
          .map((sp: any, idx: number) => ({
            id: sp.id,
            name: `${sp.firstName || ''} ${sp.lastName || ''}`.trim(),
            initials: `${sp.firstName?.[0] || ''}${sp.lastName?.[0] || ''}`.toUpperCase() || '?',
            colorIndex: idx,
          }));
        setSalespersons(spList);
      } catch (err) {
        console.error('Failed to fetch calendar metadata', err);
      } finally {
        setIsLoadingMeta(false);
      }
    };
    fetchMeta();
  }, []);

  // Build fetch params from view + filters
  const fetchParams = useMemo(() => {
    const params: any = {};
    if (filters.clinicId && filters.clinicId !== 'all') params.clinicId = filters.clinicId;
    if (filters.salesPersonId && filters.salesPersonId !== 'all') params.providerId = filters.salesPersonId;
    if (filters.status && filters.status !== 'all') params.status = filters.status;

    if (viewMode === 'week') {
      params.startDate = format(startOfWeek(viewDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      params.endDate = format(endOfWeek(viewDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
    } else {
      params.date = format(viewDate, 'yyyy-MM-dd');
    }
    return params;
  }, [viewDate, viewMode, filters]);

  // Fetch appointments whenever params change
  // Bumped on every refresh so blocked slots reload too: a block saved from the Block dialog
  // must appear without changing clinic or reloading the page (QA NEW-5).
  const [blocksVersion, setBlocksVersion] = useState(0);

  const refreshAppointments = useCallback(() => {
    dispatch(fetchClinicAppointments(fetchParams));
    setBlocksVersion((v) => v + 1);
  }, [dispatch, fetchParams]);

  useEffect(() => {
    refreshAppointments();
  }, [refreshAppointments]);

  // Fetch blocked slots. In "all clinics" mode we must load blocks for EVERY accessible clinic,
  // not just clinics[0] — otherwise other clinics' blocks are invisible and conflict detection
  // lets appointments be booked into blocked periods.
  useEffect(() => {
    const clinicIds = filters.clinicId !== 'all'
      ? [filters.clinicId]
      : clinics.map((c: any) => c.id);
    if (!clinicIds.length) { setBlockedSlots([]); return; }
    Promise.all(
      clinicIds.map((id: string) =>
        adminAPI.getBlockedSlots(id).then((r: any) => r.data || []).catch(() => [])
      )
    ).then((results) => setBlockedSlots(results.flat()));
  }, [filters.clinicId, clinics, blocksVersion]);

  // Enrich appointments with computed fields (keep doctor-private masked appointments so they render as 'Busy')
  const enrichedAppointments = useMemo(() => {
    return appointments.filter((apt: any) => !apt.isBlocked || apt.isMaskedPrivate).map((apt: any) => {
      const primaryPrice = parseFloat(String(apt.service?.price || 0));
      const additionalServicesTotal = (apt.additionalServices || []).reduce(
        (sum: number, s: any) => sum + parseFloat(String(s.price || 0)),
        0
      );
      const total =
        apt.totalAmount != null && !Number.isNaN(parseFloat(String(apt.totalAmount)))
          ? parseFloat(String(apt.totalAmount))
          : ((primaryPrice + additionalServicesTotal) || parseFloat(String(apt.amount || 0)));

      const paid =
        parseFloat(String(apt.amountPaid || 0)) ||
        parseFloat(String(apt.appointmentCompletionReport?.amountPaid || 0)) ||
        parseFloat(String(apt.advancePaymentAmount || 0));

      const hasPaymentMethod = Boolean(apt.paymentMethod && apt.paymentMethod !== '');
      const isCompleted = ['COMPLETED', 'EXECUTED'].includes(String(apt.status || '').toUpperCase());
      const isCancelled = String(apt.status || '').toUpperCase() === 'CANCELLED';

      let computedPaymentStatus: 'UNPAID' | 'PAID' | 'PARTIALLY_PAID' = 'UNPAID';

      if (!isCancelled) {
        if (paid > 0 && total > 0 && paid >= total) {
          computedPaymentStatus = 'PAID';
        } else if (paid > 0 && total > 0 && paid < total) {
          computedPaymentStatus = 'PARTIALLY_PAID';
        } else if (paid > 0 && total <= 0) {
          computedPaymentStatus = 'PAID';
        } else if (hasPaymentMethod || (isCompleted && (Number(apt.appointmentCompletionReport?.amountPaid || 0) > 0 || hasPaymentMethod))) {
          computedPaymentStatus = 'PAID';
        } else if (apt.paymentStatus === 'PAID') {
          computedPaymentStatus = 'PAID';
        }
      }

      // The appointment's salesperson is its representative; who entered it (bookedBy) only
      // counts when no representative is set.
      const ownerId = apt.representativeId || apt.representative?.id || apt.bookedById || apt.providerId || apt.provider?.id;
      const spIdx = salespersons.findIndex(sp => sp.id === ownerId);

      // Build additionalServices array with names if backend returns them
      // Backend may return apt.additionalServices = [{ id, name, price }]
      // or just apt.additionalServiceIds = [id, ...]
      const additionalServices: Array<{ name: string; price?: number }> =
        Array.isArray(apt.additionalServices) && apt.additionalServices.length > 0
          ? apt.additionalServices.map((s: any) => ({
              name: s.name || s.service?.name || `Service`,
              price: s.price ?? s.service?.price,
            }))
          : [];

      return { ...apt, computedPaymentStatus, colorIndex: spIdx >= 0 ? spIdx : 0, additionalServices };
    });
  }, [appointments, salespersons]);

  return {
    appointments: enrichedAppointments,
    clinics,
    salespersons,
    blockedSlots,
    isLoading: isLoading || isLoadingMeta,
    refreshAppointments,
    user,
  };
}

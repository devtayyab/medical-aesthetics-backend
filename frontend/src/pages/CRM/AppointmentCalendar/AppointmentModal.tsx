import { confirmDialog, promptDialog } from '@/components/molecules/ConfirmDialog';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import { Link } from 'react-router-dom';
import {
  X, Search, User, Scissors, MapPin, Clock, StickyNote,
  CreditCard, Banknote, Trash2, AlertCircle, CheckCircle, Loader2, Plus, ExternalLink, Lock, BellOff, Mail, Award
} from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { bookingAPI, crmAPI, clinicsAPI } from '@/services/api';
import clinicApi from '@/services/api/clinicApi';
import { APPOINTMENT_STATUS_OPTIONS, DURATION_OPTIONS, STATUS_CONFIG } from './constants';
import type { AppointmentFormData, CalendarAppointment, ConflictInfo } from './types';
import { createClinicUTCDateTime, getClinicLocalTime, getClinicLocalDate } from './useCalendarData';
import { isClinicClosedByHours } from './calendarRows';
import { useConflictDetection } from './useConflictDetection';
import { useSelector } from 'react-redux';
import type { RootState } from '@/store';

interface AppointmentModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialData?: Partial<AppointmentFormData>;
  existingAppointment?: CalendarAppointment | null;
  clinics: any[];
  salespersons: any[];
  appointments: any[];
  blockedSlots: any[];
  currentUserId?: string;
  onClose: () => void;
  onSuccess: () => void;
}

const TAX_RATE = 0;

function computeTotal(amount: number, tax: number, discount: number): number {
  return Math.max(0, amount + amount * tax - discount);
}

export const AppointmentModal: React.FC<AppointmentModalProps> = ({
  isOpen,
  mode,
  initialData,
  existingAppointment,
  clinics,
  salespersons,
  appointments,
  blockedSlots,
  currentUserId,
  onClose,
  onSuccess,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const isGreek = typeof window !== 'undefined' && localStorage.getItem('preferredLang') === 'el';
  // Display-only: Greek wording for the duration labels (the option values stay untouched)
  const localizeDuration = (label: string) => !isGreek ? label : label
    .replace(/(\d)\.(\d)/, '$1,$2')
    .replace(/\b1 hour\b/, '1 ώρα')
    .replace(/\bhours?\b/, 'ώρες')
    .replace(/(\d+)h (\d+)m/, '$1 ώ. $2 λ.')
    .replace(/\bmin\b/g, 'λεπτά');
  const isCompleted = Boolean(
    existingAppointment &&
    ['COMPLETED', 'EXECUTED'].includes(String(existingAppointment.status || '').toUpperCase())
  );
  // Arrived / completed / no-show and payments are only possible from the appointment start time.
  const isFutureAppointment = Boolean(
    existingAppointment && new Date(existingAppointment.startTime).getTime() > Date.now()
  );
  const STARTED_ONLY_STATUSES = ['ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW'];
  const isCancelledOrClosed = Boolean(
    existingAppointment &&
    ['CANCELLED', 'NO_SHOW', 'DELETED'].includes(String(existingAppointment.status || '').toUpperCase())
  );

  const { user } = useSelector((state: RootState) => state.auth);
  const isAdmin = user?.role === 'admin' || user?.role === 'SUPER_ADMIN';
  // A completed appointment stays locked, except that the Super Admin can still record a payment on it.
  const isSuperAdmin = String(user?.role || '').toUpperCase() === 'SUPER_ADMIN';
  // Salespeople may cancel an appointment but never delete it (also refused by the server)
  const isSalesperson = String(user?.role || '').toLowerCase() === 'salesperson';
  const paymentsLocked = isCompleted && !isSuperAdmin;
  // ...and can still correct its date, time, treatment, amount and person responsible.
  const detailsLocked = isCompleted && !isSuperAdmin;

  // Partial payments: total / paid / balance and each payment with its method (from the server).
  const [paymentSummary, setPaymentSummary] = useState<{
    total: number;
    paid: number;
    balance: number;
    giftCardRedeemed?: number;
    isFullyPaid?: boolean;
    payments: Array<{ id: string; amount: number; method: string; type: string; status: string; createdAt: string; transactionReference?: string | null; recordedBy?: string | null }>;
  } | null>(null);

  // Patient search
  const [patientSearch, setPatientSearch] = useState('');
  const [patientResults, setPatientResults] = useState<any[]>([]);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);

  // Services
  const [availableServices, setAvailableServices] = useState<any[]>([]);
  const [isLoadingServices, setIsLoadingServices] = useState(false);

  // Time Slots
  const [availableSlots, setAvailableSlots] = useState<{ value: string, label: string, available?: boolean }[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);

  // Conflict
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);

  const { checkConflict } = useConflictDetection(appointments, blockedSlots);

  // Editable agreed appointment price (totalAmount). Stored as string so staff can freely clear/edit (incl. 0).
  const [agreedPrice, setAgreedPrice] = useState<string>('');

  // Form state
  const effectiveUserId = user?.id || currentUserId || '';

  const [form, setForm] = useState<AppointmentFormData>({
    patientId: '',
    patientName: '',
    serviceId: '',
    serviceName: '',
    clinicId: '',
    clinicName: '',
    salesPersonId: effectiveUserId,
    date: format(new Date(), 'yyyy-MM-dd'),
    startTime: '',
    durationMinutes: 0,
    // A booking made by staff is saved as CONFIRMED by the server: show the same status here
    status: 'CONFIRMED',
    notes: '',
    disableNotifications: false,
    paymentMethod: '',
    amount: 0,
    tax: TAX_RATE,
    discount: 0,
    paymentStatus: 'UNPAID',
  });

  const durationOptions = useMemo(() => {
    const currentDur = parseInt(String(form.durationMinutes || 0), 10);
    const existing = DURATION_OPTIONS.find(opt => opt.value === currentDur);
    if (!existing && currentDur > 0) {
      const hours = Math.floor(currentDur / 60);
      const mins = currentDur % 60;
      let label = '';
      if (hours > 0 && mins > 0) {
        label = `${hours}h ${mins}m (${currentDur} min)`;
      } else if (hours > 0) {
        label = hours === 1 ? '1 hour (60 min)' : `${hours} hours (${currentDur} min)`;
      } else {
        label = `${mins} min`;
      }
      return [...DURATION_OPTIONS, { value: currentDur, label }].sort((a, b) => a.value - b.value);
    }
    return DURATION_OPTIONS;
  }, [form.durationMinutes]);

  // Initialize form when modal opens
  useEffect(() => {
    if (!isOpen) return;

    if (mode === 'edit' && existingAppointment) {
      const apt = existingAppointment;
      const start = new Date(apt.startTime);
      const end = new Date(apt.endTime);
      const durationMs = end.getTime() - start.getTime();
      const durationMin = Math.round(durationMs / 60000);

      const clientName = apt.client?.firstName
        ? `${apt.client.firstName} ${apt.client.lastName || ''}`.trim()
        : apt.clientDetails?.fullName || '';

      // Calculate total amount = explicit appointment totalAmount (including €0), else primary + additional services
      const primaryPrice = parseFloat(String(apt.service?.price || 0));
      const additionalServicesTotal = (apt.additionalServices || [])
        .reduce((sum: number, s: any) => sum + parseFloat(String(s.price || 0)), 0);
      const serviceAmount = apt.totalAmount != null && !Number.isNaN(parseFloat(String(apt.totalAmount)))
        ? parseFloat(String(apt.totalAmount))
        : (primaryPrice + additionalServicesTotal || parseFloat(String(apt.amount || 0)));
      setAgreedPrice(String(serviceAmount));

      const paid = parseFloat(String(apt.amountPaid || 0));

      let paymentStatus: 'UNPAID' | 'PAID' | 'PARTIALLY_PAID' = 'UNPAID';
      const isVenuePayment = String(apt.paymentMethod || '').toLowerCase() === 'venue';
      const isActuallyPaid = apt.status !== 'CANCELLED' && (
        paid > 0 ||
        Number(apt.appointmentCompletionReport?.amountPaid || 0) > 0 ||
        (!isVenuePayment && apt.paymentMethod != null && apt.paymentMethod !== '')
      );
      if (isActuallyPaid) {
        paymentStatus = (paid > 0 && paid < serviceAmount) ? 'PARTIALLY_PAID' : 'PAID';
      }

      // Staff / Booker resolution: include sales, admin, manager AND clinic staff
      // (secretariat, clinic_owner, doctor) so clinic bookings never fall back to "Unassigned".
      const staffRoles = ['salesperson', 'manager', 'admin', 'super_admin', 'secretariat', 'clinic_owner', 'doctor'];
      const repRole = String((apt as any).representative?.role || '').toLowerCase();
      const bookedRole = String((apt as any).bookedBy?.role || (apt as any).bookedByInfo?.role || '').toLowerCase();
      const validBookedId = (apt as any).bookedById && (
        staffRoles.includes(bookedRole) ||
        salespersons.some(sp => sp.id === (apt as any).bookedById)
      )
        ? (apt as any).bookedById
        : (apt as any).bookedBy?.id && staffRoles.includes(bookedRole)
        ? (apt as any).bookedBy.id
        : (apt as any).bookedByInfo?.id && staffRoles.includes(bookedRole)
        ? (apt as any).bookedByInfo.id
        : '';
      const validRepId = (apt as any).representativeId && (!repRole || staffRoles.includes(repRole))
        ? (apt as any).representativeId
        : (apt as any).representative?.id && staffRoles.includes(repRole)
        ? (apt as any).representative.id
        : '';
      const rawBookedId = validRepId || validBookedId || '';
      const isClientBooker = (bookedRole === 'client' && !validRepId) ||
        rawBookedId === apt.clientId ||
        rawBookedId === (apt as any).client?.id;
      const bookedPersonId = isClientBooker ? '' : rawBookedId;

      setSelectedPatient(apt.client || { id: apt.clientId, firstName: clientName });
      setForm({
        patientId: apt.clientId,
        patientName: clientName,
        serviceId: apt.serviceId,
        additionalServiceIds: apt.additionalServiceIds || [],
        serviceName: apt.service?.name || (apt as any).serviceName || '',
        clinicId: apt.clinicId,
        clinicName: apt.clinic?.name || '',
        salesPersonId: bookedPersonId || '',
        date: getClinicLocalDate(apt.startTime, apt.clinic?.timezone || 'Europe/Athens'),
        startTime: (() => {
          const tz = apt.clinic?.timezone || 'Europe/Athens';
          const { hour, minute } = getClinicLocalTime(apt.startTime, tz);
          return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
        })(),
        durationMinutes: durationMin,
        status: apt.status as any,
        notes: apt.notes || '',
        disableNotifications: Boolean((apt as any).disableNotifications),
        sendInvitation: false,
        paymentMethod: apt.paymentMethod as any || '',
        amount: serviceAmount,
        tax: TAX_RATE,
        discount: 0,
        paymentStatus,
      });
    } else {
      // Create mode — ALWAYS start from a clean form. Do NOT spread the previous
      // state: after viewing an existing appointment it still holds that
      // appointment's time/duration/clinic, which leaked into the new form.
      const defaultPersonId = initialData?.salesPersonId || effectiveUserId;
      const initialClinicValid =
        initialData?.clinicId &&
        (clinics.length === 0 || clinics.some((c: any) => c.id === initialData.clinicId));
      const resolvedClinicId = initialClinicValid
        ? initialData!.clinicId!
        : (clinics.length === 1 ? clinics[0].id : '');
      const resolvedClinicName =
        clinics.find((c: any) => c.id === resolvedClinicId)?.name || initialData?.clinicName || '';

      setForm({
        patientId: '',
        patientName: '',
        serviceId: '',
        additionalServiceIds: [],
        serviceName: '',
        salesPersonId: defaultPersonId,
        date: format(new Date(), 'yyyy-MM-dd'),
        startTime: '',
        durationMinutes: 0,
        status: 'CONFIRMED',
        notes: '',
        disableNotifications: false,
        sendInvitation: false,
        paymentMethod: '',
        amount: 0,
        tax: TAX_RATE,
        discount: 0,
        paymentStatus: 'UNPAID',
        ...(initialData || {}),
        clinicId: resolvedClinicId,
        clinicName: resolvedClinicName,
      });
      setSelectedPatient(null);
      setAgreedPrice('');
      setAvailableSlots([]);
      if (!resolvedClinicId) {
        setAvailableServices([]);
      }
    }

    setConflict(null);
    setPatientSearch('');
    setPatientResults([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode, existingAppointment, initialData, currentUserId, user]);

  // If clinics finish loading after the create modal opened and the user only has one clinic, select it automatically.
  useEffect(() => {
    if (!isOpen || mode !== 'create' || form.clinicId || clinics.length !== 1) return;
    setForm(prev => (prev.clinicId ? prev : { ...prev, clinicId: clinics[0].id, clinicName: clinics[0].name || '' }));
  }, [isOpen, mode, form.clinicId, clinics]);

  // Correcting a wrongly entered payment (admins): the line being edited, with its new values.
  const [paymentEdit, setPaymentEdit] = useState<{ id: string; amount: string; method: string } | null>(null);
  const [isCorrectingPayment, setIsCorrectingPayment] = useState(false);

  const loadPaymentSummary = useCallback(async () => {
    if (!isOpen || mode !== 'edit' || !existingAppointment?.id) {
      setPaymentSummary(null);
      return;
    }
    try {
      const res: any = await bookingAPI.getPaymentSummary(existingAppointment.id);
      const sum = res?.data || null;
      setPaymentSummary(sum);
      if (sum) {
        const balance = Number(sum.balance || 0);
        const paid = Number(sum.paid || 0);
        const totalNum = Number(sum.total || 0);
        const hasCompletedPayment = Array.isArray(sum.payments) && sum.payments.some(
          (p: any) => p.status === 'completed' && (p.type === 'payment' || p.type === 'deposit'),
        );
        const isFullyPaid = Boolean(sum.isFullyPaid) || (balance <= 0 && (paid > 0 || (totalNum === 0 && hasCompletedPayment)));
        setForm(prev => ({
          ...prev,
          // Ask only for the open balance (or €0 when settled at €0).
          amount: balance > 0 ? balance : (isFullyPaid ? paid : totalNum),
          paymentStatus: isFullyPaid ? 'PAID' : (paid > 0 && balance > 0 ? 'PARTIALLY_PAID' : 'UNPAID'),
        }));
      }
    } catch {
      setPaymentSummary(null);
    }
  }, [isOpen, mode, existingAppointment?.id]);

  useEffect(() => {
    loadPaymentSummary();
  }, [loadPaymentSummary]);

  // Fetch services whenever modal opens or clinic changes
  useEffect(() => {
    if (!isOpen) return;
    if (!form.clinicId) {
      setAvailableServices([]);
      return;
    }
    let cancelled = false;
    setIsLoadingServices(true);
    clinicsAPI.getServices(form.clinicId)
      .then((res: any) => {
        if (cancelled) return;
        const raw = Array.isArray(res?.data) ? res.data : (res?.data?.data || []);
        const normalized = raw.map((s: any) => ({
          ...s,
          name: s.name || s.treatment?.name || 'Unnamed Service',
        }));
        const sorted = [...normalized].sort((a: any, b: any) =>
          (a.name || '').localeCompare(b.name || '', ['el', 'en'], { sensitivity: 'base' })
        );
        setAvailableServices(sorted);
      })
      .catch(() => {
        if (!cancelled) setAvailableServices([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingServices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, form.clinicId]);

  // Fetch available slots
  useEffect(() => {
    if (!form.clinicId || !form.serviceId || !form.date) {
      setAvailableSlots([]);
      return;
    }

    // Get the clinic timezone so we display slots in clinic local time
    // (same approach as AppointmentBooking.tsx formatClinicTime)
    const clinic = clinics.find((c: any) => c.id === form.clinicId);
    const clinicTz = clinic?.timezone || 'Europe/Athens';

    const formatInClinicTz = (utcIso: string): string => {
      const d = new Date(utcIso);
      try {
        const formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: clinicTz,
          hour: 'numeric',
          minute: 'numeric',
          hour12: false,
        });
        const parts = formatter.formatToParts(d);
        const h = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
        const m = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
        const normalizedH = h === 24 ? 0 : h;
        return `${normalizedH.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
      } catch {
        return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
      }
    };

    setIsLoadingSlots(true);
    bookingAPI.getAvailability({
      clinicId: form.clinicId,
      // All selected treatments, so busy slots reflect the full duration (e.g. 60 + 30 = 90 min).
      serviceId: [form.serviceId, ...(form.additionalServiceIds || [])].filter((id, i, arr) => !!id && arr.indexOf(id) === i),
      date: form.date,
      providerId: (existingAppointment?.providerId || existingAppointment?.provider?.id) || undefined,
      // Past times: admins only (the server enforces this too).
      allowPast: isAdmin,
      excludeAppointmentId: mode === 'edit' && existingAppointment ? existingAppointment.id : undefined,
      durationMinutes: form.durationMinutes > 0 ? form.durationMinutes : undefined,
    })
      .then((res: any) => {
        const slotsData = res.data?.slots || res.data?.data || res.data;
        const slots = Array.isArray(slotsData) ? slotsData : [];
        if (slots.length > 0) {
          const formattedSlots = slots.map((s: any) => {
            // Convert UTC ISO → clinic timezone → HH:mm (24h)
            const timeStr = formatInClinicTz(s.startTime);
            return { value: timeStr, label: timeStr, available: s.available !== false };
          });
          setAvailableSlots(formattedSlots);
        } else {
          setAvailableSlots([]);
        }
      })
      .catch(() => setAvailableSlots([]))
      .finally(() => setIsLoadingSlots(false));
  }, [form.clinicId, form.serviceId, form.additionalServiceIds, form.date, form.durationMinutes, form.salesPersonId, clinics, mode, existingAppointment, isAdmin]);

  // Patient search
  useEffect(() => {
    if (patientSearch.length < 2) { setPatientResults([]); return; }
    const timer = setTimeout(async () => {
      setIsSearchingPatients(true);
      try {
        // Clinic accounts never search the BeautyDoctors CRM: only their own
        // patients, and a BD client only by the exact full phone number
        const role = String(user?.role || '').toLowerCase();
        if (['clinic_owner', 'doctor', 'secretariat'].includes(role)) {
          const own = await clinicApi.patients.search(patientSearch, form.clinicId || undefined);
          setPatientResults(own || []);
          return;
        }

        const [leadsRes, custRes] = await Promise.all([
          crmAPI.getLeads({ search: patientSearch }),
          crmAPI.getCustomers({ search: patientSearch })
        ]);

        const leads = leadsRes.data?.data || leadsRes.data || [];
        const custRecords = custRes.data?.data || custRes.data || [];
        const customers = custRecords.map((r: any) => ({ ...r.customer, isCustomer: true }));

        const combined = [...customers, ...leads];
        const unique = [];
        const seen = new Set();

        for (const p of combined) {
          // Use email or phone or id as a unique key to deduplicate Lead vs Customer entries
          const key = p.email || p.phone || p.id;
          if (key && !seen.has(key)) {
            seen.add(key);
            unique.push(p);
          } else if (!key) {
            unique.push(p);
          }
        }

        setPatientResults(unique);
      } catch {
        setPatientResults([]);
      } finally {
        setIsSearchingPatients(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [patientSearch, user?.role, form.clinicId]);

  const catalogPrice = useMemo(() => {
    const ids = Array.from(new Set([form.serviceId, ...(form.additionalServiceIds || [])].filter(Boolean)));
    if (ids.length === 0) return 0;
    if (availableServices.length > 0) {
      return ids.reduce((sum, id) => {
        const svc = availableServices.find(s => s.id === id);
        return sum + (svc ? (parseFloat(String(svc.price || '0')) || 0) : 0);
      }, 0);
    }
    if (mode === 'edit' && existingAppointment) {
      const p = parseFloat(String(existingAppointment.service?.price || 0));
      const add = (existingAppointment.additionalServices || []).reduce((s: number, x: any) => s + parseFloat(String(x.price || 0)), 0);
      return p + add;
    }
    return 0;
  }, [form.serviceId, form.additionalServiceIds, availableServices, mode, existingAppointment]);

  const handleServicesChange = (rawSelectedIds: string[]) => {
    // De-duplicate so the same service can't be counted twice (as primary + additional),
    // which would double the amount and duration and send a duplicate id to the API.
    const selectedIds = Array.from(new Set(rawSelectedIds));

    if (selectedIds.length === 0) {
      setForm(prev => ({
        ...prev,
        serviceId: '',
        additionalServiceIds: [],
        serviceName: '',
        amount: 0,
        durationMinutes: 60,
      }));
      setAgreedPrice('');
      return;
    }

    const primaryId = selectedIds[0];
    const additionalIds = selectedIds.slice(1);
    const primarySvc = availableServices.find(s => s.id === primaryId);

    let totalAmount = 0;
    let totalDuration = 0;

    selectedIds.forEach(id => {
      const svc = availableServices.find(s => s.id === id);
      if (svc) {
        totalAmount += parseFloat(String(svc.price || '0')) || 0;
        const dur = parseInt(String(svc.durationMinutes || svc.duration || 0), 10);
        totalDuration += (dur > 0 ? dur : 30);
      }
    });

    if (totalDuration <= 0) totalDuration = 60;

    const alreadyPaid = paymentSummary
      ? Number(paymentSummary.paid || 0) + Number((paymentSummary as any).giftCardRedeemed || 0)
      : Number(existingAppointment?.amountPaid || 0);

    setForm(prev => ({
      ...prev,
      serviceId: primaryId,
      additionalServiceIds: additionalIds,
      serviceName: primarySvc?.name || '',
      amount: mode === 'edit' ? Math.max(0, Math.round((totalAmount - alreadyPaid) * 100) / 100) : totalAmount,
      durationMinutes: totalDuration,
    }));
    setAgreedPrice(String(totalAmount));
  };

  // Auto-populate default duration from selected services ONLY when duration is not set yet (create mode).
  // Never overwrite an existing appointment's saved custom duration or a manual user override.
  useEffect(() => {
    if (mode !== 'create' || !availableServices.length || !form.serviceId || form.durationMinutes > 0) return;
    const allSelectedIds = Array.from(new Set([form.serviceId, ...(form.additionalServiceIds || [])].filter(Boolean)));
    let calculatedDuration = 0;
    allSelectedIds.forEach(id => {
      const svc = availableServices.find(s => s.id === id);
      if (svc) {
        const dur = parseInt(String(svc.durationMinutes || svc.duration || 0), 10);
        calculatedDuration += (dur > 0 ? dur : 30);
      }
    });

    if (calculatedDuration > 0) {
      setForm(prev => ({
        ...prev,
        durationMinutes: calculatedDuration,
      }));
    }
  }, [mode, availableServices, form.serviceId, form.additionalServiceIds, form.durationMinutes]);

  // Compute exact HH:mm end time from startTime + durationMinutes
  const computedEndTime = useMemo(() => {
    if (!form.startTime || !form.durationMinutes || form.durationMinutes <= 0) return '';
    const [h, m] = form.startTime.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return '';
    const totalMins = h * 60 + m + form.durationMinutes;
    if (totalMins >= 24 * 60) return '23:59';
    const endH = Math.floor(totalMins / 60);
    const endM = totalMins % 60;
    return `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
  }, [form.startTime, form.durationMinutes]);

  const [endTimeInput, setEndTimeInput] = useState<string>('');
  const isEndTimeInvalid = useMemo(() => {
    if (!form.startTime || !endTimeInput) return false;
    const [sh, sm] = form.startTime.split(':').map(Number);
    const [eh, em] = endTimeInput.split(':').map(Number);
    if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) return false;
    return (eh * 60 + em) <= (sh * 60 + sm);
  }, [form.startTime, endTimeInput]);

  useEffect(() => {
    setEndTimeInput(computedEndTime);
  }, [computedEndTime]);

  const handleEndTimeChange = (newEndTime: string) => {
    setEndTimeInput(newEndTime);
    if (!form.startTime || !newEndTime) return;
    const [sh, sm] = form.startTime.split(':').map(Number);
    const [eh, em] = newEndTime.split(':').map(Number);
    if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) return;
    const diff = (eh * 60 + em) - (sh * 60 + sm);
    if (diff > 0 && diff <= 720) {
      setForm(prev => ({ ...prev, durationMinutes: diff }));
    }
  };

  const handleClinicChange = (clinicId: string) => {
    const clinic = clinics.find(c => c.id === clinicId);
    setForm(prev => ({
      ...prev,
      clinicId,
      clinicName: clinic?.name || '',
      serviceId: '',
      additionalServiceIds: [],
      serviceName: '',
      amount: 0,
      // A time picked for another clinic is meaningless here
      startTime: mode === 'edit' ? prev.startTime : '',
      durationMinutes: mode === 'edit' ? prev.durationMinutes : 0,
    }));
    setAvailableServices([]);
    setAvailableSlots([]);
    setAgreedPrice('');
  };

  const selectPatient = (patient: any) => {
    setSelectedPatient(patient);
    setForm(prev => ({
      ...prev,
      patientId: patient.id,
      patientName: `${patient.firstName} ${patient.lastName || ''}`.trim(),
    }));
    setPatientSearch('');
    setPatientResults([]);
  };

  const displaySlots = React.useMemo(() => {
    // Only show slots when treatment+clinic are selected (availableSlots was fetched)
    if (availableSlots.length === 0) return [];

    const exists = availableSlots.some(s => s.value === form.startTime);
    // Only edit mode may inject its own (off-grid) time. In create mode a time that
    // isn't in the fetched list must never be shown as a free slot.
    if (exists || !form.startTime || mode !== 'edit') return availableSlots;

    // Edit mode: the existing appointment time may not be in the fetched slots — add it
    const [h, m] = form.startTime.split(':');
    const missingSlot = {
      value: form.startTime,
      label: `${h.padStart(2, '0')}:${m}`,
      available: true
    };

    return [...availableSlots, missingSlot].sort((a, b) => a.value.localeCompare(b.value));
  }, [availableSlots, form.startTime, mode]);

  const validateAndCheckConflict = useCallback((): boolean => {
    if (!form.isNewPatient && !form.patientId) { toast.error('Please select a patient.'); return false; }
    if (form.isNewPatient && (!form.newPatientDetails?.fullName || !form.newPatientDetails?.phone || !form.newPatientDetails?.email?.trim())) {
      toast.error('Please provide name, phone number, and email for the new patient.');
      return false;
    }
    if (!form.serviceId) { toast.error('Please select a treatment.'); return false; }
    if (!form.clinicId) { toast.error('Please select a clinic.'); return false; }
    if (!form.date || !form.startTime) { toast.error('Please set date and time.'); return false; }
    if (isEndTimeInvalid) {
      toast.error(isGreek ? 'Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης.' : 'End time must be after start time.');
      return false;
    }
    if (!form.durationMinutes || form.durationMinutes <= 0) { toast.error('Please set a duration.'); return false; }

    const clinic = clinics.find(c => c.id === form.clinicId);
    const tz = clinic?.timezone || 'Europe/Athens';
    const localDate = new Date(form.date + 'T00:00:00');
    const startUTC = createClinicUTCDateTime(localDate, form.startTime, tz);
    const endUTC = new Date(startUTC.getTime() + form.durationMinutes * 60000);

    // Settling an already-past appointment in place (replacing treatments / adjusting duration or price)
    // should never be blocked by historical overlap warnings for any user role.
    const existingStartMs = existingAppointment?.startTime ? new Date(existingAppointment.startTime).getTime() : NaN;
    const isSettlingPastInPlace =
      mode === 'edit' &&
      existingAppointment != null &&
      Number.isFinite(existingStartMs) &&
      existingStartMs < Date.now() &&
      Math.floor(startUTC.getTime() / 60000) === Math.floor(existingStartMs / 60000) &&
      String(form.clinicId) === String(existingAppointment.clinicId);

    if (!isSettlingPastInPlace) {
      const conflictResult = checkConflict({
        startTime: startUTC.toISOString(),
        endTime: endUTC.toISOString(),
        salesPersonId: form.salesPersonId,
        clinicId: form.clinicId,
        excludeAppointmentId: mode === 'edit' ? existingAppointment?.id : undefined,
        treatmentRooms: clinic?.treatmentRooms,
      });

      if (conflictResult.hasConflict) {
        setConflict(conflictResult);
        return false;
      }
    }
    setConflict(null);
    return true;
  }, [form, clinics, checkConflict, mode, existingAppointment, isEndTimeInvalid, isGreek]);

  const handleSave = async (eOrOverrideStatus?: any) => {
    if (isSubmittingRef.current) return;
    if (detailsLocked) {
      toast.error(isGreek ? 'Το ολοκληρωμένο ραντεβού είναι κλειδωμένο και δεν μπορεί να τροποποιηθεί.' : 'Completed appointments are locked and cannot be modified.');
      return;
    }
    const overrideStatus = typeof eOrOverrideStatus === 'string' ? eOrOverrideStatus.toUpperCase() : undefined;
    // Super Admin correcting a completed appointment: details only, the status never changes.
    const targetStatus = isCompleted
      ? String(existingAppointment?.status || '').toUpperCase()
      : String(overrideStatus || form.status || '').toUpperCase();
    const statusChanged = mode === 'create' || targetStatus !== String(existingAppointment?.status || '').toUpperCase();
    if (statusChanged && STARTED_ONLY_STATUSES.includes(targetStatus)) {
      const startMs = mode === 'edit' && existingAppointment
        ? new Date(existingAppointment.startTime).getTime()
        : createClinicUTCDateTime(new Date(form.date + 'T00:00:00'), form.startTime || '00:00', clinics.find(c => c.id === form.clinicId)?.timezone || 'Europe/Athens').getTime();
      if (startMs > Date.now()) {
        toast.error(isGreek ? 'Αυτή η κατάσταση επιτρέπεται μόνο από την ώρα έναρξης του ραντεβού.' : 'This status is only possible from the appointment start time.');
        return;
      }
    }
    // Cancelling a PAID appointment: payment stays as is; only an admin decides on a refund.
    let refund = false;
    const paidSoFar = Number(paymentSummary?.paid ?? existingAppointment?.amountPaid ?? 0);
    if (mode === 'edit' && statusChanged && targetStatus === 'CANCELLED' && paidSoFar > 0) {
      if (isAdmin) {
        refund = await confirmDialog({
          message: isGreek
            ? `Το ραντεβού έχει πληρωθεί (€${paidSoFar.toFixed(2)}). Επιστροφή χρημάτων;`
            : `This appointment is paid (€${paidSoFar.toFixed(2)}). Refund?`,
          confirmText: isGreek ? 'ΕΠΙΣΤΡΟΦΗ' : 'Refund',
          cancelText: isGreek ? 'ΧΩΡΙΣ ΕΠΙΣΤΡΟΦΗ' : 'No refund',
        });
      } else if (!(await confirmDialog({
        message: isGreek
          ? 'Το ραντεβού έχει πληρωθεί. Η πληρωμή δεν αλλάζει, ο διαχειριστής αποφασίζει για επιστροφή. Ακύρωση;'
          : 'This appointment is paid. The payment stays as is and an admin decides on a refund. Cancel it?',
        confirmText: isGreek ? 'ΝΑΙ, ΑΚΥΡΩΣΗ' : 'Yes, cancel it',
        cancelText: isGreek ? 'ΠΙΣΩ' : 'Back',
        danger: true,
      }))) {
        return;
      }
    }
    // Optional cancellation reason; the client sees it on the cancelled appointment (QA Y33).
    let cancellationReason = '';
    if (mode === 'edit' && statusChanged && targetStatus === 'CANCELLED') {
      const answer = await promptDialog({
        message: isGreek ? 'Λόγος ακύρωσης (προαιρετικό, το βλέπει ο πελάτης):' : 'Cancellation reason (optional, visible to the client):',
        multiline: true,
      });
      if (answer === null) return;
      cancellationReason = answer.trim();
    }
    const isCancelling = mode === 'edit' && targetStatus === 'CANCELLED';
    // Never block cancelling an appointment on slot/overlap or price validation.
    let parsedAgreedPrice: number | undefined;
    if (!isCancelling) {
      if (!validateAndCheckConflict()) return;
      const trimmedPrice = agreedPrice.trim();
      parsedAgreedPrice = trimmedPrice !== '' ? Number(trimmedPrice) : undefined;
      if (parsedAgreedPrice !== undefined && (!Number.isFinite(parsedAgreedPrice) || parsedAgreedPrice < 0)) {
        toast.error(isGreek ? 'Παρακαλούμε εισάγετε έγκυρη τιμή (€0 ή μεγαλύτερη).' : 'Please enter a valid price (€0 or higher).');
        return;
      }
    }
    // The clinic is closed that weekday (its working hours): ask before booking there. Asked for
    // a new appointment and when an existing one is moved to another day.
    if (!isCancelling && form.date) {
      const bookingClinic = clinics.find(c => c.id === form.clinicId);
      const bookingDay = new Date(form.date + 'T00:00:00');
      const previousDay = mode === 'edit' && existingAppointment?.startTime
        ? getClinicLocalDate(existingAppointment.startTime, bookingClinic?.timezone || 'Europe/Athens')
        : '';
      if (previousDay !== form.date && isClinicClosedByHours(bookingClinic, bookingDay)) {
        const dayLabel = bookingDay.toLocaleDateString(isGreek ? 'el-GR' : 'en-GB', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
        const proceed = await confirmDialog({
          message: isGreek
            ? `Η κλινική «${bookingClinic?.name || ''}» είναι ΚΛΕΙΣΤΗ την ημέρα αυτή (${dayLabel}) σύμφωνα με το ωράριό της. Να καταχωρηθεί το ραντεβού παρ' όλα αυτά;`
            : `The clinic "${bookingClinic?.name || ''}" is CLOSED on this day (${dayLabel}) according to its working hours. Book the appointment anyway?`,
          confirmText: isGreek ? 'ΝΑΙ, ΚΑΤΑΧΩΡΗΣΗ' : 'Yes, book it',
          cancelText: isGreek ? 'ΠΙΣΩ' : 'Back',
          danger: true,
        });
        if (!proceed) return;
      }
    }
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    const clinic = clinics.find(c => c.id === form.clinicId);
    const tz = clinic?.timezone || 'Europe/Athens';
    const localDate = new Date(form.date + 'T00:00:00');
    const startUTC = createClinicUTCDateTime(localDate, form.startTime, tz);
    const endUTC = new Date(startUTC.getTime() + form.durationMinutes * 60000);

    try {
      if (mode === 'create') {
        const additionalServiceIds = (form.additionalServiceIds || []).filter(id => !!id && id !== form.serviceId);

        const payload: any = {
          clinicId: form.clinicId,
          serviceId: form.serviceId,
          additionalServiceIds: additionalServiceIds.length > 0 ? additionalServiceIds : undefined,
          providerId: undefined, // Let backend assign the clinic doctor or use selected provider
          representativeId: form.salesPersonId || undefined,
          bookedById: effectiveUserId || undefined,
          startTime: startUTC.toISOString(),
          endTime: endUTC.toISOString(),
          status: overrideStatus || form.status,
          notes: form.notes,
          disableNotifications: Boolean(form.disableNotifications),
          sendInvitation: Boolean(form.sendInvitation && !form.disableNotifications && !/^\s*(απ[όο]|from)\s+fresha\b/i.test(form.notes || '')),
          ...(parsedAgreedPrice !== undefined ? { totalAmount: parsedAgreedPrice } : {}),
        };

        if (form.isNewPatient && form.newPatientDetails) {
          payload.clientId = '00000000-0000-0000-0000-000000000000'; // dummy ID for backend to know it's a new customer
          payload.clientDetails = form.newPatientDetails;
        } else {
          payload.clientId = form.patientId;
        }

        await bookingAPI.createAppointment(payload);

        toast.success('Appointment created successfully!');
      } else if (isCancelling) {
        // Cancel directly via status endpoint so slot/past-time/detail checks never block cancellation.
        const extra: { refund?: boolean; reason?: string; notes?: string } = {};
        if (refund) extra.refund = true;
        if (cancellationReason) extra.reason = cancellationReason;
        if ((form.notes || '').trim() && (form.notes || '') !== (existingAppointment?.notes || '')) {
          extra.notes = form.notes;
        }
        await bookingAPI.updateStatus(existingAppointment!.id, 'CANCELLED', Object.keys(extra).length ? extra : undefined);
        toast.success(isGreek ? 'Το ραντεβού ακυρώθηκε.' : 'Appointment cancelled.');
      } else {
        await bookingAPI.updateAppointment(existingAppointment!.id, {
          clinicId: form.clinicId,
          startTime: startUTC.toISOString(),
          endTime: endUTC.toISOString(),
          serviceId: form.serviceId,
          additionalServiceIds: form.additionalServiceIds,
          representativeId: form.salesPersonId || undefined,
          bookedById: form.salesPersonId || undefined,
          notes: form.notes,
          disableNotifications: Boolean(form.disableNotifications),
          ...(parsedAgreedPrice !== undefined ? { totalAmount: parsedAgreedPrice } : {}),
        });
        // Update status separately if changed
        const finalStatus = targetStatus;
        if (finalStatus !== String(existingAppointment?.status || '').toUpperCase()) {
          const extra: { refund?: boolean; reason?: string } = {};
          if (refund) extra.refund = true;
          await bookingAPI.updateStatus(existingAppointment!.id, finalStatus, Object.keys(extra).length ? extra : undefined);
        }
        toast.success('Appointment updated successfully!');
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save appointment.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (detailsLocked) {
      toast.error(isGreek ? 'Το ολοκληρωμένο ραντεβού είναι κλειδωμένο και δεν μπορεί να διαγραφεί.' : 'Completed appointments are locked and cannot be deleted.');
      return;
    }
    if (!existingAppointment) return;
    if (!(await confirmDialog({
      message: isGreek ? 'Θέλετε σίγουρα να διαγράψετε αυτό το ραντεβού;' : 'Are you sure you want to delete this appointment?',
      danger: true,
    }))) return;
    setIsDeleting(true);
    try {
      await bookingAPI.deleteAppointment(existingAppointment.id);
      toast.success(isGreek ? 'Το ραντεβού διαγράφηκε.' : 'Appointment deleted.');
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to delete appointment.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirm = async () => {
    if (!existingAppointment) return;
    setIsSubmitting(true);
    try {
      await bookingAPI.updateStatus(existingAppointment.id, 'CONFIRMED');
      toast.success(isGreek ? 'Το ραντεβού επιβεβαιώθηκε.' : 'Appointment confirmed.');
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || (isGreek ? 'Η επιβεβαίωση απέτυχε.' : 'Failed to confirm appointment.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePayAtVenue = async () => {
    if (isCompleted) return;
    if (!existingAppointment) return;
    setIsSubmitting(true);
    try {
      await bookingAPI.updateStatus(existingAppointment.id, 'PENDING');
      toast.success('Marked as Pay at Venue — appointment stays pending.');
      if (existingAppointment) {
        existingAppointment.paymentMethod = 'VENUE';
      }
      setForm(prev => ({ ...prev, paymentStatus: 'UNPAID', paymentMethod: 'VENUE' }));
      onSuccess();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to update.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Admins correct a wrongly entered payment; on a completed appointment only the Super Admin.
  const canCorrectPayments = mode === 'edit' && isAdmin && (!isCompleted || isSuperAdmin);
  const handleCorrectPayment = async () => {
    if (!existingAppointment || !paymentEdit || isCorrectingPayment) return;
    const amount = Number(String(paymentEdit.amount).replace(',', '.'));
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error(isGreek ? 'Μη έγκυρο ποσό.' : 'Invalid amount.');
      return;
    }
    setIsCorrectingPayment(true);
    try {
      await bookingAPI.correctPayment(existingAppointment.id, paymentEdit.id, { amount, method: paymentEdit.method });
      toast.success(isGreek ? 'Η πληρωμή διορθώθηκε.' : 'Payment corrected.');
      if (amount > 0) existingAppointment.paymentMethod = paymentEdit.method.toUpperCase() as any;
      setPaymentEdit(null);
      await loadPaymentSummary();
      onSuccess?.();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      toast.error((Array.isArray(msg) ? msg[0] : msg) || (isGreek ? 'Η διόρθωση απέτυχε.' : 'Could not correct the payment.'));
    } finally {
      setIsCorrectingPayment(false);
    }
  };

  // What the client has already paid for this appointment (payments + gift card).
  const paidSoFar = paymentSummary
    ? Number(paymentSummary.paid || 0) + Number((paymentSummary as any).giftCardRedeemed || 0)
    : Number(existingAppointment?.amountPaid || 0);

  // Changing the appointment price also changes what is still to be collected, so the payment
  // box never keeps asking for the old price.
  const changeAgreedPrice = (value: string) => {
    setAgreedPrice(value);
    const price = value.trim() !== '' ? Number(value) : NaN;
    if (mode === 'edit' && Number.isFinite(price) && price >= 0) {
      setForm(prev => ({ ...prev, amount: Math.max(0, Math.round((price - paidSoFar) * 100) / 100) }));
    }
  };

  // Persist any edited price, replaced treatment(s), or notes before recording a payment:
  // otherwise the payment would be booked against the old price/service (and €0 settlements need totalAmount = 0).
  const savePriceBeforePayment = async (overrideTotal?: number): Promise<boolean> => {
    if (!existingAppointment) return false;
    const trimmed = agreedPrice.trim();
    const price = overrideTotal !== undefined ? overrideTotal : (trimmed !== '' ? Number(trimmed) : undefined);
    if (price !== undefined && (!Number.isFinite(price) || price < 0)) {
      toast.error(isGreek ? 'Παρακαλούμε εισάγετε έγκυρη τιμή (€0 ή μεγαλύτερη).' : 'Please enter a valid price (€0 or higher).');
      return false;
    }
    const patch: any = {};
    const savedRaw = paymentSummary ? paymentSummary.total : existingAppointment.totalAmount;
    const saved = savedRaw != null ? Number(savedRaw) : NaN;
    if (price !== undefined && (!Number.isFinite(saved) || Math.abs(saved - price) >= 0.005)) {
      patch.totalAmount = price;
    }
    const curAdditional = (form.additionalServiceIds || []).filter(id => !!id && id !== form.serviceId);
    const prevAdditional = (existingAppointment.additionalServiceIds || []).filter(id => !!id && id !== existingAppointment.serviceId);
    const servicesChanged =
      (form.serviceId && String(form.serviceId) !== String(existingAppointment.serviceId)) ||
      JSON.stringify([...curAdditional].sort()) !== JSON.stringify([...prevAdditional].sort());
    if (servicesChanged && form.serviceId) {
      patch.serviceId = form.serviceId;
      patch.additionalServiceIds = curAdditional;
      const clinic = clinics.find(c => c.id === form.clinicId);
      const tz = clinic?.timezone || 'Europe/Athens';
      const localDate = new Date(form.date + 'T00:00:00');
      const startUTC = createClinicUTCDateTime(localDate, form.startTime, tz);
      const endUTC = new Date(startUTC.getTime() + Math.max(1, form.durationMinutes || 30) * 60000);
      patch.endTime = endUTC.toISOString();
    }
    if ((form.notes || '') !== (existingAppointment.notes || '')) {
      patch.notes = form.notes;
    }
    if (Object.keys(patch).length === 0) return true;
    await bookingAPI.updateAppointment(existingAppointment.id, patch);
    if (patch.totalAmount !== undefined) {
      existingAppointment.totalAmount = patch.totalAmount as any;
      setAgreedPrice(String(patch.totalAmount));
    }
    if (patch.serviceId) {
      existingAppointment.serviceId = patch.serviceId;
      existingAppointment.additionalServiceIds = patch.additionalServiceIds;
    }
    if (patch.notes !== undefined) {
      existingAppointment.notes = patch.notes;
    }
    return true;
  };

  const handlePayCard = async () => {
    if (paymentsLocked) return;
    if (!existingAppointment) return;
    const chargeAmount = computeTotal(form.amount, form.tax, form.discount);
    if (!Number.isFinite(chargeAmount) || chargeAmount < 0) {
      toast.error(isGreek ? 'Παρακαλούμε εισάγετε έγκυρο ποσό (€0 ή μεγαλύτερο).' : 'Please enter a valid amount (€0 or higher).');
      return;
    }
    setIsSubmitting(true);
    try {
      if (isFutureAppointment) {
        toast.error(isGreek ? 'Η πληρωμή καταχωρείται από την ώρα έναρξης του ραντεβού.' : 'Payments can be recorded from the appointment start time.');
        return;
      }
      const zeroOverride = chargeAmount === 0 && paidSoFar === 0 ? 0 : undefined;
      // A completed appointment's price and treatment are locked: only the payment is recorded.
      if (!isCompleted && !(await savePriceBeforePayment(zeroOverride))) return;
      await bookingAPI.recordPayment(existingAppointment.id, {
        amount: chargeAmount,
        method: 'card',
        notes: chargeAmount === 0 ? 'Settled at €0 (Card)' : 'Paid via Card',
      });
      toast.success(isGreek ? 'Η πληρωμή με κάρτα καταχωρήθηκε!' : 'Card payment recorded!');
      existingAppointment.amountPaid = Number(existingAppointment.amountPaid || 0) + chargeAmount;
      existingAppointment.paymentMethod = 'CARD';
      setForm(prev => ({ ...prev, paymentMethod: 'card' }));
      await loadPaymentSummary();
      onSuccess();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to record card payment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePayCash = async () => {
    if (paymentsLocked) return;
    if (!existingAppointment) return;
    const chargeAmount = computeTotal(form.amount, form.tax, form.discount);
    if (!Number.isFinite(chargeAmount) || chargeAmount < 0) {
      toast.error(isGreek ? 'Παρακαλούμε εισάγετε έγκυρο ποσό (€0 ή μεγαλύτερο).' : 'Please enter a valid amount (€0 or higher).');
      return;
    }
    setIsSubmitting(true);
    try {
      if (isFutureAppointment) {
        toast.error(isGreek ? 'Η πληρωμή καταχωρείται από την ώρα έναρξης του ραντεβού.' : 'Payments can be recorded from the appointment start time.');
        return;
      }
      const zeroOverride = chargeAmount === 0 && paidSoFar === 0 ? 0 : undefined;
      // A completed appointment's price and treatment are locked: only the payment is recorded.
      if (!isCompleted && !(await savePriceBeforePayment(zeroOverride))) return;
      await bookingAPI.recordPayment(existingAppointment.id, {
        amount: chargeAmount,
        method: 'cash',
        notes: chargeAmount === 0 ? 'Settled at €0 (Cash)' : 'Paid via Cash',
      });
      toast.success(isGreek ? 'Η πληρωμή με μετρητά καταχωρήθηκε!' : 'Cash payment recorded!');
      existingAppointment.amountPaid = Number(existingAppointment.amountPaid || 0) + chargeAmount;
      existingAppointment.paymentMethod = 'CASH';
      setForm(prev => ({ ...prev, paymentMethod: 'cash' }));
      await loadPaymentSummary();
      onSuccess();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to record cash payment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const total = computeTotal(form.amount, form.tax, form.discount);

  // Start time of the appointment being created, in the clinic's timezone.
  const isNewFormFuture = (() => {
    if (mode !== 'create' || !form.date) return false;
    const tz = clinics.find(c => c.id === form.clinicId)?.timezone || 'Europe/Athens';
    const start = createClinicUTCDateTime(new Date(form.date + 'T00:00:00'), form.startTime || '00:00', tz).getTime();
    return Number.isFinite(start) && start > Date.now();
  })();

  return ReactDOM.createPortal(
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 z-[9999] bg-slate-900/40 backdrop-blur-sm transition-opacity duration-300 ${isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        onClick={onClose}
      />

      {/* Modal Container */}
      <div
        className={`fixed inset-y-0 right-0 z-[10000] w-full max-w-2xl bg-white shadow-2xl flex flex-col transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${isOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-emerald-600 to-emerald-500">
          <div>
            <h2 className="text-base font-black text-white">
              {mode === 'create' ? (isGreek ? 'Νέο Ραντεβού' : 'New Appointment') : (isGreek ? 'Επεξεργασία Ραντεβού' : 'Edit Appointment')}
            </h2>
            <p className="text-[10px] text-emerald-100 font-semibold">
              {mode === 'create' ? (isGreek ? 'Συμπληρώστε τα παρακάτω στοιχεία' : 'Fill in the details below') : existingAppointment ? `ID: #${existingAppointment.id.slice(-8).toUpperCase()}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Pending appointment (e.g. booked online by the client): confirm in one click */}
            {mode === 'edit' && existingAppointment && String(existingAppointment.status || '').toUpperCase() === 'PENDING' && (
              <button
                onClick={handleConfirm}
                disabled={isSubmitting}
                className="h-8 px-4 rounded-lg bg-white text-emerald-700 text-[11px] font-black uppercase tracking-wide hover:bg-emerald-50 transition-colors disabled:opacity-50"
              >
                {isGreek ? 'Επιβεβαίωση' : 'Confirm'}
              </button>
            )}
            <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>



        {/* Conflict Alert */}
        {conflict?.hasConflict && (
          <div className="mx-6 mt-3 p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
            <p className="text-[12px] text-red-700 font-semibold">{conflict.message}</p>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {isCompleted && (
            <div className="flex items-center gap-2 p-3 mb-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-semibold">
              <Lock className="w-4 h-4 flex-shrink-0 text-amber-600" />
              <span>
                {isGreek
                  ? 'Αυτό το ραντεβού έχει ολοκληρωθεί και είναι κλειδωμένο. Η ημερομηνία, ώρα, θεραπεία, ποσό και κατάσταση δεν μπορούν να τροποποιηθούν.'
                  : 'This appointment is completed and locked. Date, time, treatment, price, and status cannot be modified.'}
                {isSuperAdmin && (isGreek
                  ? ' Ως Super Admin μπορείτε να διορθώσετε ημερομηνία, ώρα, θεραπεία, ποσό και υπεύθυνο, και να καταχωρήσετε πληρωμή. Η κατάσταση δεν αλλάζει.'
                  : ' As Super Admin you can still correct the date, time, treatment, amount and person responsible, and record a payment. The status does not change.')}
              </span>
            </div>
          )}
          <div className={`space-y-4 ${detailsLocked ? 'pointer-events-none opacity-75 select-none' : ''}`}>
            {/* Patient Search */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide">
                  <User className="inline w-3 h-3 mr-1" /> {isGreek ? 'Πελάτης *' : 'Patient *'}
                </label>
                {mode === 'create' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPatient(null);
                      setForm(prev => ({
                        ...prev,
                        isNewPatient: !prev.isNewPatient,
                        patientId: '',
                        patientName: '',
                        newPatientDetails: { fullName: '', email: '', phone: '' }
                      }));
                    }}
                    className="text-[10px] font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded"
                  >
                    {form.isNewPatient ? (isGreek ? 'Υπάρχων πελάτης' : 'Use Existing') : (isGreek ? '+ Νέος πελάτης' : '+ New Patient')}
                  </button>
                )}
              </div>

              {form.isNewPatient ? (
                <div className="space-y-2 bg-slate-50 p-3 border border-slate-200 rounded-xl">
                  <input
                    type="text"
                    placeholder={isGreek ? 'Ονοματεπώνυμο *' : 'Full Name *'}
                    value={form.newPatientDetails?.fullName || ''}
                    onChange={e => setForm(prev => ({ ...prev, newPatientDetails: { ...prev.newPatientDetails!, fullName: e.target.value } }))}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder={isGreek ? 'Τηλέφωνο *' : 'Phone *'}
                      value={form.newPatientDetails?.phone || ''}
                      onChange={e => setForm(prev => ({ ...prev, newPatientDetails: { ...prev.newPatientDetails!, phone: e.target.value } }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                    <input
                      type="email"
                      required
                      placeholder="Email *"
                      value={form.newPatientDetails?.email || ''}
                      onChange={e => setForm(prev => ({ ...prev, newPatientDetails: { ...prev.newPatientDetails!, email: e.target.value } }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                  </div>
                </div>
              ) : selectedPatient ? (
                <div className="flex items-center gap-2 p-3 bg-indigo-50 border border-indigo-200 rounded-xl">
                  <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white text-[11px] font-black">
                    {selectedPatient.firstName?.[0]?.toUpperCase() || 'P'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[12px] font-bold text-slate-800 truncate">
                        {form.patientName}
                      </p>
                      {(Boolean((selectedPatient as any)?.isBeautyDoctorsMember) || Boolean((existingAppointment as any)?.isBeautyDoctorsClient)) && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                          <Award className="w-2.5 h-2.5" />
                          {isGreek ? 'Μέλος Beauty Doctors' : 'Beauty Doctors Member'}
                        </span>
                      )}
                    </div>
                    {selectedPatient.phone && (
                      <p className="text-[10px] text-slate-400">{selectedPatient.phone}</p>
                    )}
                  </div>
                  {(selectedPatient.id || form.patientId) && !['clinic_owner', 'doctor', 'secretariat'].includes(String(user?.role || '').toLowerCase()) && (
                    <Link
                      to={`/crm/customer/${selectedPatient.id || form.patientId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="pointer-events-auto text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-white hover:bg-indigo-100 border border-indigo-200 px-2 py-1 rounded-lg flex items-center gap-1 transition-colors shrink-0 shadow-xs"
                      title={isGreek ? 'Άνοιγμα προφίλ πελάτη σε νέα καρτέλα' : 'Open Patient Profile in new tab'}
                    >
                      <ExternalLink className="w-3 h-3" /> {isGreek ? 'Προφίλ' : 'Profile'}
                    </Link>
                  )}
                  <button
                    onClick={() => { setSelectedPatient(null); setForm(prev => ({ ...prev, patientId: '', patientName: '' })); }}
                    className="w-6 h-6 flex items-center justify-center rounded-lg bg-red-100 text-red-500 hover:bg-red-200 transition-colors shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={patientSearch}
                    onChange={e => setPatientSearch(e.target.value)}
                    placeholder={isGreek ? 'Αναζήτηση πελάτη με όνομα ή τηλέφωνο...' : 'Search patient by name or phone...'}
                    className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:border-transparent"
                  />
                  {isSearchingPatients && (
                    <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 animate-spin" />
                  )}
                  {patientResults.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-10 max-h-48 overflow-y-auto">
                      {patientResults.map(p => (
                        <button
                          key={p.id}
                          onClick={() => selectPatient(p)}
                          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-slate-50 transition-colors text-left border-b border-slate-50 last:border-0"
                        >
                          <div className="w-7 h-7 bg-indigo-100 rounded-lg flex items-center justify-center text-indigo-600 text-[10px] font-black">
                            {p.firstName?.[0]?.toUpperCase()}
                          </div>
                          <div>
                            <p className="text-[12px] font-bold text-slate-700">{p.firstName} {p.lastName}</p>
                            <p className="text-[10px] text-slate-400">{p.phone || p.email}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Clinic */}
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                <MapPin className="inline w-3 h-3 mr-1" /> {isGreek ? 'Κλινική *' : 'Clinic *'}
              </label>
              <SearchableSelect
                value={form.clinicId || ''}
                onChange={value => handleClinicChange(value)}
                options={[...clinics].sort((a, b) => (a.name || '').localeCompare(b.name || '', ['el', 'en'], { sensitivity: 'base' })).map(c => ({ value: c.id, label: c.name }))}
                placeholder={isGreek ? 'Επιλέξτε κλινική...' : 'Select clinic...'}
              />
            </div>

            {/* Treatment */}
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                <Scissors className="inline w-3 h-3 mr-1" /> {isGreek ? 'Θεραπεία *' : 'Treatment *'}
              </label>
              {isLoadingServices ? (
                <div className="flex items-center gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />
                  <span className="text-[12px] text-slate-400">{isGreek ? 'Φόρτωση θεραπειών...' : 'Loading services...'}</span>
                </div>
              ) : (
                <div className="space-y-2">
                  <SearchableSelect
                    value={form.serviceId || ''}
                    onChange={value => {
                      const newIds = [value, ...(form.additionalServiceIds || [])];
                      handleServicesChange(newIds.filter(Boolean));
                    }}
                    disabled={!form.clinicId}
                    placeholder={form.clinicId ? (isGreek ? 'Επιλέξτε κύρια θεραπεία...' : 'Select primary treatment...') : (isGreek ? 'Επιλέξτε πρώτα κλινική' : 'Select clinic first')}
                    options={availableServices.map(s => ({
                      value: s.id,
                      label: `${s.name} ${s.price ? `— €${s.price}` : ''} ${s.durationMinutes ? `(${s.durationMinutes}m)` : ''}`.trim()
                    }))}
                  />

                  {form.additionalServiceIds?.map((id, index) => (
                    <div key={`additional-${index}`} className="flex items-center gap-2">
                      <div className="flex-1">
                        <SearchableSelect
                          value={id || ''}
                          onChange={value => {
                            const newAdditional = [...(form.additionalServiceIds || [])];
                            newAdditional[index] = value;
                            handleServicesChange([form.serviceId, ...newAdditional]);
                          }}
                          placeholder={isGreek ? 'Επιλέξτε επιπλέον θεραπεία...' : 'Select additional treatment...'}
                          options={availableServices.map(s => ({
                            value: s.id,
                            label: `${s.name} ${s.price ? `— €${s.price}` : ''} ${s.durationMinutes ? `(${s.durationMinutes}m)` : ''}`.trim()
                          }))}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const newAdditional = [...(form.additionalServiceIds || [])];
                          newAdditional.splice(index, 1);
                          handleServicesChange([form.serviceId, ...newAdditional].filter(Boolean));
                        }}
                        className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}

                  {form.serviceId && (
                    <button
                      type="button"
                      onClick={() => {
                        handleServicesChange([form.serviceId, ...(form.additionalServiceIds || []), '']);
                      }}
                      className="text-[12px] font-semibold text-indigo-600 hover:text-indigo-700 flex items-center"
                    >
                      <Plus className="w-3 h-3 mr-1" /> {isGreek ? 'Προσθήκη επιπλέον θεραπείας' : 'Add another treatment'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Editable Agreed Price (€) — always visible so staff never miss it; activates as soon as a treatment is picked */}
            {(() => {
              const hasTreatment = Boolean(form.serviceId);
              const priceLocked = !hasTreatment || detailsLocked;
              const numericAgreed = agreedPrice.trim() !== '' ? Number(agreedPrice) : null;
              const isOverridden = hasTreatment && numericAgreed !== null && Number.isFinite(numericAgreed) && Math.abs(numericAgreed - catalogPrice) > 0.005;
              return (
                <div className={`p-3 border rounded-xl space-y-1.5 ${hasTreatment ? 'bg-emerald-50/60 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <label className={`text-[11px] font-black uppercase tracking-wide flex items-center gap-1.5 ${hasTreatment ? 'text-emerald-900' : 'text-slate-500'}`}>
                      <Banknote className={`w-3.5 h-3.5 ${hasTreatment ? 'text-emerald-600' : 'text-slate-400'}`} />
                      {isGreek ? 'Τιμή ραντεβού (€)' : 'Appointment Price (€)'}
                    </label>
                    <div className="flex items-center gap-2">
                      {isOverridden && (
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                          {isGreek ? 'Προσαρμοσμένη' : 'Custom'}
                        </span>
                      )}
                      {isOverridden && !priceLocked && (
                        <button
                          type="button"
                          onClick={() => changeAgreedPrice(String(catalogPrice))}
                          className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                        >
                          {isGreek ? `Επαναφορά (€${catalogPrice.toFixed(2)})` : `Reset (€${catalogPrice.toFixed(2)})`}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="relative">
                    <span className={`absolute left-3 top-1/2 -translate-y-1/2 text-sm font-black ${hasTreatment ? 'text-emerald-700' : 'text-slate-400'}`}>€</span>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      disabled={priceLocked}
                      value={agreedPrice}
                      onChange={(e) => changeAgreedPrice(e.target.value)}
                      placeholder={hasTreatment ? catalogPrice.toFixed(2) : (isGreek ? 'Επιλέξτε θεραπεία...' : 'Select treatment first...')}
                      className="w-full pl-8 pr-3 py-2 bg-white border border-emerald-300 rounded-lg text-[14px] font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:bg-slate-100 disabled:border-slate-200 disabled:text-slate-400"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500">
                    {hasTreatment
                      ? (isGreek
                          ? `Τιμή καταλόγου: €${catalogPrice.toFixed(2)} — Μπορείτε να ορίσετε τη συμφωνημένη τιμή για αυτό το ραντεβού.`
                          : `Catalog price: €${catalogPrice.toFixed(2)} — You can set the agreed price for this appointment.`)
                      : (isGreek
                          ? 'Επιλέξτε πρώτα θεραπεία για να εμφανιστεί και να επεξεργαστείτε την τιμή.'
                          : 'Select a treatment first to view and edit the agreed price.')}
                  </p>
                </div>
              );
            })()}

            {/* Assigned Staff Member / Υπεύθυνος ραντεβού */}
            {(() => {
              const roleBadgeLabel = (rawRole?: string) => {
                const r = String(rawRole || '').toLowerCase();
                if (r === 'secretariat') return isGreek ? 'Γραμματεία' : 'Secretariat';
                if (r === 'clinic_owner') return isGreek ? 'Ιδιοκτήτης Κλινικής' : 'Clinic Owner';
                if (r === 'doctor') return isGreek ? 'Ιατρός' : 'Doctor';
                if (r === 'admin' || r === 'super_admin') return isGreek ? 'Διαχειριστής' : 'Admin';
                if (r === 'manager') return isGreek ? 'Διευθυντής' : 'Manager';
                if (r === 'salesperson') return isGreek ? 'Πωλήσεις' : 'Sales';
                return '';
              };
              const clinicRoles = ['secretariat', 'clinic_owner', 'doctor'];
              const allStaffRoles = ['salesperson', 'manager', 'admin', 'super_admin', 'secretariat', 'clinic_owner', 'doctor'];
              const bookerObj = existingAppointment?.bookedBy || (existingAppointment as any)?.bookedByInfo;
              const repObj = (existingAppointment as any)?.representative;
              const bookerRole = String(bookerObj?.role || '').toLowerCase();
              const repRole = String(repObj?.role || '').toLowerCase();
              const isClinicBooking =
                mode === 'edit' &&
                existingAppointment &&
                (existingAppointment.appointmentSource === 'clinic_own' ||
                  clinicRoles.includes(bookerRole) ||
                  clinicRoles.includes(repRole));
              const isDirectOnlineBooking =
                mode === 'edit' &&
                existingAppointment &&
                !isClinicBooking &&
                !form.salesPersonId;

              const formatStaffLabel = (person: any) => {
                const name = person?.name || `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'Staff';
                const rLabel = roleBadgeLabel(person?.role);
                return rLabel ? `${name} – ${rLabel}` : name;
              };

              return (
                <div>
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide">
                      <User className="inline w-3 h-3 mr-1" /> {isGreek ? 'Υπεύθυνος ραντεβού' : 'Assigned Staff Member'}
                    </label>
                    {mode === 'edit' && existingAppointment && (
                      <span
                        className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                          isClinicBooking
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : isDirectOnlineBooking
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        }`}
                      >
                        {isClinicBooking
                          ? (isGreek ? 'Ραντεβού Κλινικής' : 'Clinic Appointment')
                          : isDirectOnlineBooking
                            ? (isGreek ? 'Απευθείας Online Κράτηση' : 'Direct Online Booking')
                            : (isGreek ? 'Κράτηση Beauty Doctors' : 'Beauty Doctors Booking')}
                      </span>
                    )}
                  </div>
                  <select
                    value={form.salesPersonId}
                    onChange={e => setForm(prev => ({ ...prev, salesPersonId: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                  >
                    <option value="">{isGreek ? 'Χωρίς ανάθεση (Απευθείας Κράτηση)' : 'Unassigned (Direct Online Booking)'}</option>
                    {salespersons.map(sp => (
                      <option key={sp.id} value={sp.id}>{sp.name}</option>
                    ))}
                    {user && !salespersons.some(sp => sp.id === user.id) && (
                      <option value={user.id}>
                        {`${user.firstName || ''} ${user.lastName || ''}`.trim()}{roleBadgeLabel(user.role) ? ` – ${roleBadgeLabel(user.role)}` : ''} ({isGreek ? 'Εγώ' : 'Me'})
                      </option>
                    )}
                    {existingAppointment?.bookedBy &&
                      allStaffRoles.includes(String(existingAppointment.bookedBy.role || '').toLowerCase()) &&
                      existingAppointment.bookedBy.id !== existingAppointment.clientId &&
                      existingAppointment.bookedBy.id !== (existingAppointment as any).client?.id &&
                      !salespersons.some(sp => sp.id === existingAppointment.bookedBy?.id) &&
                      existingAppointment.bookedBy?.id !== user?.id && (
                        <option value={existingAppointment.bookedBy.id}>
                          {formatStaffLabel(existingAppointment.bookedBy)}
                        </option>
                    )}
                    {(existingAppointment as any)?.representative &&
                      allStaffRoles.includes(String((existingAppointment as any).representative.role || '').toLowerCase()) &&
                      (existingAppointment as any).representative.id !== existingAppointment?.clientId &&
                      (existingAppointment as any).representative.id !== (existingAppointment as any)?.client?.id &&
                      (existingAppointment as any).representative.id !== existingAppointment?.bookedBy?.id &&
                      !salespersons.some(sp => sp.id === (existingAppointment as any).representative?.id) &&
                      (existingAppointment as any).representative?.id !== user?.id && (
                        <option value={(existingAppointment as any).representative.id}>
                          {formatStaffLabel((existingAppointment as any).representative)}
                        </option>
                    )}
                    {form.salesPersonId &&
                      form.salesPersonId !== existingAppointment?.clientId &&
                      form.salesPersonId !== (existingAppointment as any)?.client?.id &&
                      !salespersons.some(sp => sp.id === form.salesPersonId) &&
                      form.salesPersonId !== user?.id &&
                      form.salesPersonId !== existingAppointment?.bookedBy?.id &&
                      form.salesPersonId !== (existingAppointment as any)?.representative?.id && (
                        <option value={form.salesPersonId}>
                          {(existingAppointment as any)?.bookedByInfo
                            ? formatStaffLabel((existingAppointment as any).bookedByInfo)
                            : ((existingAppointment as any)?.bookedByName || 'Assigned Staff')}
                        </option>
                    )}
                  </select>

                  {/* Doctor / Specialist & Execution info display in edit mode */}
                  {mode === 'edit' && existingAppointment && (
                    <div className="mt-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-[11px]">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-slate-400 uppercase text-[9px] tracking-wider">
                          {isGreek ? 'Τύπος Κράτησης' : 'Booking Type'}:
                        </span>
                        <span className="font-black text-slate-700">
                          {isClinicBooking
                            ? (isGreek ? 'Ραντεβού Κλινικής' : 'Clinic Appointment')
                            : isDirectOnlineBooking
                              ? (isGreek ? 'Απευθείας Online Κράτηση' : 'Direct Online Booking')
                              : (isGreek ? 'Κράτηση Beauty Doctors' : 'Beauty Doctors Booking')}
                        </span>
                      </div>
                      <div className="flex justify-between items-center pt-1 border-t border-slate-100">
                        <span className="font-bold text-slate-400 uppercase text-[9px] tracking-wider">
                          {isGreek ? 'Ιατρός / Ειδικός' : 'Doctor / Specialist'}:
                        </span>
                        <span className={`font-black ${existingAppointment.providerName ? 'text-indigo-600' : 'text-slate-400 italic'}`}>
                          {/* Server-resolved doctor (QA #34); never the owner/secretary/sales account that booked */}
                          {existingAppointment.providerName ? `Dr. ${existingAppointment.providerName}` : (isGreek ? 'Χωρίς ανάθεση' : 'Not assigned')}
                        </span>
                      </div>
                      {((existingAppointment as any).executedByName || (existingAppointment as any).executedByInfo?.name || (existingAppointment as any).appointmentCompletionReport?.recordedByName) && (
                        <div className="flex justify-between items-center pt-1 border-t border-slate-100">
                          <span className="font-bold text-emerald-600 uppercase text-[9px] tracking-wider">
                            {isGreek ? 'Εκτελέστηκε από' : 'Executed By'}:
                          </span>
                          <span className="font-black text-emerald-700">
                            {(existingAppointment as any).executedByName || (existingAppointment as any).executedByInfo?.name || (existingAppointment as any).appointmentCompletionReport?.recordedByName}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Target Date */}
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                {isGreek ? 'Ημερομηνία *' : 'Target Date *'}
              </label>
              <input
                type="date"
                value={form.date}
                onChange={e => setForm(prev => ({ ...prev, date: e.target.value }))}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>

            {/* Available Windows */}
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                {isGreek ? 'Διαθέσιμες ώρες' : 'Available Windows'}
              </label>
              {isLoadingSlots ? (
                <div className="flex items-center gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />
                  <span className="text-[12px] text-slate-400">{isGreek ? 'Φόρτωση διαθέσιμων ωρών...' : 'Loading slots...'}</span>
                </div>
              ) : displaySlots.length > 0 ? (
                <div className="grid grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
                  {displaySlots.map(opt => {
                    const isSelected = form.startTime === opt.value;
                    // Busy slots are always disabled when creating. In edit mode the
                    // appointment's own current slot stays selectable.
                    const isDisabled = !opt.available && !(mode === 'edit' && isSelected);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => setForm(prev => ({ ...prev, startTime: opt.value }))}
                        className={`py-2 px-1 text-[11px] font-bold rounded-lg border transition-all ${
                          isDisabled
                            ? 'bg-red-50 border-red-200 text-red-400 line-through cursor-not-allowed'
                            : isSelected
                              ? 'bg-slate-800 border-slate-800 text-white shadow-md'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : !form.serviceId ? (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
                  <span className="text-[12px] text-slate-400">{isGreek ? 'Επιλέξτε θεραπεία για να δείτε τις διαθέσιμες ώρες' : 'Select a Treatment to view available slots'}</span>
                </div>
              ) : (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
                  <span className="text-[12px] text-slate-400">{isGreek ? 'Δεν υπάρχουν διαθέσιμες ώρες' : 'No slots available'}</span>
                </div>
              )}
              <p className="text-[10px] text-slate-500 mt-1.5">
                {isGreek
                  ? 'Επιλέξτε ένα προτεινόμενο slot ή πληκτρολογήστε οποιαδήποτε ώρα έναρξης & λήξης παρακάτω (π.χ. 17:45–18:00).'
                  : 'Select a suggested slot above or enter any custom start & end time below (e.g. 17:45–18:00).'}
              </p>
            </div>

            {/* Start Time, End Time & Duration */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                    <Clock className="inline w-3 h-3 mr-1" /> {isGreek ? 'Ώρα έναρξης *' : 'Start Time *'}
                  </label>
                  <input
                    type="time"
                    value={form.startTime || ''}
                    onChange={e => setForm(prev => ({ ...prev, startTime: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                    <Clock className="inline w-3 h-3 mr-1" /> {isGreek ? 'Ώρα λήξης *' : 'End Time *'}
                  </label>
                  <input
                    type="time"
                    value={endTimeInput}
                    disabled={!form.startTime}
                    onChange={e => handleEndTimeChange(e.target.value)}
                    className={`w-full px-3 py-2.5 bg-slate-50 border rounded-xl text-[12px] text-slate-700 font-semibold focus:outline-none focus:ring-2 disabled:opacity-50 ${
                      isEndTimeInvalid
                        ? 'border-red-400 focus:ring-red-400'
                        : 'border-slate-200 focus:ring-indigo-400'
                    }`}
                  />
                  {isEndTimeInvalid && (
                    <p className="text-[10px] text-red-600 font-semibold mt-1">
                      {isGreek ? 'Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης.' : 'End time must be after start time.'}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide">
                    <Clock className="inline w-3 h-3 mr-1" /> {isGreek ? 'Διάρκεια' : 'Duration'}
                  </label>
                  {form.durationMinutes > 0 && (
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      {form.durationMinutes} {isGreek ? 'λεπτά' : 'min'}
                    </span>
                  )}
                </div>
                <select
                  value={form.durationMinutes}
                  onChange={e => setForm(prev => ({ ...prev, durationMinutes: parseInt(e.target.value, 10) }))}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-400"
                >
                  {!form.durationMinutes && (
                    <option value={0} disabled>{isGreek ? 'Επιλέξτε θεραπεία...' : 'Select a treatment...'}</option>
                  )}
                  {durationOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>{localizeDuration(opt.label)}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Status */}
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                {isGreek ? 'Κατάσταση' : 'Status'}
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {APPOINTMENT_STATUS_OPTIONS.filter(opt =>
                  // Arrived / completed / no-show only from the start time (still show the current one).
                  // In create mode only an admin (entering a past visit) may pick them.
                  !(STARTED_ONLY_STATUSES.includes(opt.value) && (mode === 'create' ? !isAdmin : isFutureAppointment) && form.status !== opt.value)
                ).map(opt => {
                  const cfg = STATUS_CONFIG[opt.value] || STATUS_CONFIG.PENDING;
                  const isSelected = form.status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      onClick={() => setForm(prev => ({ ...prev, status: opt.value as any }))}
                      disabled={isCompleted}
                      className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-[10px] font-bold transition-all ${isSelected
                        ? `${cfg.bg} ${cfg.border} ${cfg.text} shadow-sm`
                        : 'bg-slate-50 border-slate-200 text-slate-400 hover:border-slate-300'
                        }`}
                    >
                      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${isSelected ? cfg.dot : 'bg-slate-300'}`} />
                      {(opt as any).labelGr && isGreek ? (opt as any).labelGr : opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Notes */}
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                <StickyNote className="inline w-3 h-3 mr-1" /> {isGreek ? 'Σημειώσεις' : 'Notes'}
              </label>
              <textarea
                value={form.notes}
                onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
                rows={3}
                placeholder={isGreek ? 'Προσθέστε σημειώσεις για αυτό το ραντεβού...' : 'Add any notes about this appointment...'}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 resize-none"
              />
            </div>

            {/* Disable Notifications Toggle */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(form.disableNotifications) || /^\s*(απ[όο]|from)\s+fresha\b/i.test(form.notes || '')}
                  disabled={/^\s*(απ[όο]|from)\s+fresha\b/i.test(form.notes || '')}
                  onChange={e => setForm(prev => ({
                    ...prev,
                    disableNotifications: e.target.checked,
                    sendInvitation: e.target.checked ? false : prev.sendInvitation,
                  }))}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-[12px] font-bold text-slate-700">
                    <BellOff className="w-3.5 h-3.5 text-slate-500" />
                    <span>{isGreek ? 'Απενεργοποίηση ειδοποιήσεων (Email & Push)' : 'Disable Notifications (Email & Push)'}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {/^\s*(απ[όο]|from)\s+fresha\b/i.test(form.notes || '')
                      ? (isGreek ? 'Αυτόματα απενεργοποιημένες για ραντεβού από Fresha.' : 'Automatically disabled for appointments imported from Fresha.')
                      : (isGreek ? 'Δεν θα σταλούν αυτόματα email, push ειδοποιήσεις ή υπενθυμίσεις για αυτό το ραντεβού.' : 'No automatic emails, push notifications, or reminders will be sent for this appointment.')}
                  </p>
                </div>
              </label>

              {mode === 'create' && (() => {
                const notificationsBlocked = Boolean(form.disableNotifications) || /^\s*(απ[όο]|from)\s+fresha\b/i.test(form.notes || '');
                return (
                  <label className={`flex items-start gap-2.5 pt-2.5 border-t border-slate-200 select-none ${notificationsBlocked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      checked={!notificationsBlocked && Boolean(form.sendInvitation)}
                      disabled={notificationsBlocked}
                      onChange={e => setForm(prev => ({ ...prev, sendInvitation: e.target.checked }))}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-[12px] font-bold text-slate-700">
                        <Mail className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{isGreek ? 'Αποστολή πρόσκλησης λογαριασμού στον πελάτη' : 'Send Invitation to Customer'}</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {isGreek
                          ? 'Στέλνει μία φορά το email ενεργοποίησης λογαριασμού ("Ορίστε τον κωδικό σας") αν ο πελάτης έχει έγκυρο email.'
                          : 'Sends the one-time "Set your password" account invitation email if the customer has a valid email.'}
                      </p>
                    </div>
                  </label>
                );
              })()}
            </div>
          </div>

          {/* ── Payment Section ── */}
          <div className={`pt-2 border-t border-slate-100 ${paymentsLocked ? 'pointer-events-none opacity-75 select-none' : ''}`}>

            {/* Services breakdown (edit mode, multi-service) */}
            {mode === 'edit' && existingAppointment && (() => {
              const primarySvc = existingAppointment.service;
              const additionalSvcs: Array<{ name: string; price?: number }> = existingAppointment.additionalServices || [];
              const hasMultiple = additionalSvcs.length > 0 || (existingAppointment.additionalServiceIds?.length || 0) > 0;
              if (!hasMultiple && !primarySvc) return null;
              const primaryP = parseFloat(String(primarySvc?.price || 0));
              const addTotal = additionalSvcs.reduce((s: number, x: any) => s + parseFloat(String(x.price || 0)), 0);
              const grandTotal = primaryP + addTotal;
              const savedTotal = existingAppointment.totalAmount != null && !Number.isNaN(parseFloat(String(existingAppointment.totalAmount)))
                ? parseFloat(String(existingAppointment.totalAmount))
                : grandTotal;
              return (
                <div className="mb-3 rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-3 py-2 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-[10px] font-black text-slate-600 uppercase tracking-widest">{isGreek ? 'Θεραπείες' : 'Services'}</span>
                    <span className="text-[11px] font-black text-emerald-600">
                      {isGreek ? 'Σύνολο' : 'Total'}: €{savedTotal.toFixed(2)}
                      {Math.abs(savedTotal - grandTotal) > 0.005 && (
                        <span className="ml-1.5 text-[10px] font-semibold text-slate-400 line-through">€{grandTotal.toFixed(2)}</span>
                      )}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {primarySvc && (
                      <div className="flex items-center justify-between px-3 py-2 bg-emerald-50/50">
                        <span className="text-[11px] font-bold text-slate-700 truncate mr-2">{primarySvc.name || primarySvc.treatment?.name || (isGreek ? 'Κύρια θεραπεία' : 'Primary Service')}</span>
                        <span className="text-[11px] font-black text-emerald-600 flex-shrink-0">€{primaryP.toFixed(2)}</span>
                      </div>
                    )}
                    {additionalSvcs.map((s: any, i: number) => (
                      <div key={i} className="flex items-center justify-between px-3 py-2">
                        <span className="text-[11px] font-bold text-slate-600 truncate mr-2">{s.name}</span>
                        <span className="text-[11px] font-black text-emerald-600 flex-shrink-0">€{parseFloat(String(s.price || 0)).toFixed(2)}</span>
                      </div>
                    ))}
                    {additionalSvcs.length === 0 && (existingAppointment.additionalServiceIds?.length || 0) > 0 && (
                      <div className="px-3 py-2">
                        <span className="text-[10px] text-slate-400 italic">+ {existingAppointment.additionalServiceIds.length} more service(s)</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Payment status badge */}
            {mode === 'edit' && paymentSummary && (paymentSummary.paid > 0 || (paymentSummary.payments && paymentSummary.payments.length > 0)) && (
              <div className="mb-3 rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 px-3 py-2 border-b border-slate-100 text-[11px] font-black text-slate-700">
                  {isGreek ? 'Σύνολο' : 'Total'} €{Number(paymentSummary.total || 0).toFixed(2)} - {isGreek ? 'Πληρώθηκαν' : 'Paid'} €{Number(paymentSummary.paid || 0).toFixed(2)} - {isGreek ? 'Υπόλοιπο' : 'Balance'} €{Number(paymentSummary.balance || 0).toFixed(2)}
                </div>
                <div className="divide-y divide-slate-100">
                  {paymentSummary.payments.filter(pmt => pmt.type !== 'void').map(pmt => {
                    const isVoided = String(pmt.status).toLowerCase() === 'voided';
                    const canCorrect = canCorrectPayments && pmt.type === 'payment' && String(pmt.status).toLowerCase() === 'completed' && !pmt.transactionReference;
                    const editing = paymentEdit?.id === pmt.id;
                    return (
                      <div key={pmt.id} className="px-3 py-1.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className={isVoided ? 'text-slate-400 line-through' : 'text-slate-600'}>
                            {new Date(pmt.createdAt).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}
                            {' · '}{String(pmt.method || '').toUpperCase()}{pmt.type !== 'payment' ? ` · ${pmt.type}` : ''}
                          </span>
                          <span className="flex items-center gap-2 flex-shrink-0">
                            {isVoided && <span className="text-[10px] font-bold text-slate-400">{isGreek ? 'διορθώθηκε' : 'corrected'}</span>}
                            <span className={`font-black ${isVoided ? 'text-slate-400 line-through' : pmt.type === 'refund' ? 'text-red-600' : 'text-emerald-600'}`}>
                              {pmt.type === 'refund' ? '-' : ''}€{Number(pmt.amount || 0).toFixed(2)}
                            </span>
                            {canCorrect && !editing && (
                              <button
                                type="button"
                                onClick={() => setPaymentEdit({ id: pmt.id, amount: Number(pmt.amount || 0).toFixed(2), method: String(pmt.method || 'cash').toLowerCase() === 'cash' ? 'cash' : 'card' })}
                                className="px-2 py-0.5 rounded-md border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                              >
                                {isGreek ? 'Διόρθωση' : 'Correct'}
                              </button>
                            )}
                          </span>
                        </div>
                        {editing && paymentEdit && (
                          <div className="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                            <p className="text-[10px] font-semibold text-amber-800">
                              {isGreek
                                ? 'Η λάθος καταχώριση ακυρώνεται και καταχωρείται η σωστή. Με ποσό 0 η πληρωμή αφαιρείται.'
                                : 'The wrong entry is voided and the correct one is recorded. Amount 0 removes the payment.'}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={paymentEdit.amount}
                                onChange={e => setPaymentEdit(prev => (prev ? { ...prev, amount: e.target.value } : prev))}
                                className="w-24 px-2 py-1.5 border border-slate-300 rounded-lg text-[12px] font-bold text-slate-800 bg-white"
                                aria-label={isGreek ? 'Σωστό ποσό' : 'Correct amount'}
                              />
                              <select
                                value={paymentEdit.method}
                                onChange={e => setPaymentEdit(prev => (prev ? { ...prev, method: e.target.value } : prev))}
                                className="px-2 py-1.5 border border-slate-300 rounded-lg text-[12px] font-bold text-slate-800 bg-white"
                                aria-label={isGreek ? 'Τρόπος πληρωμής' : 'Payment method'}
                              >
                                <option value="cash">{isGreek ? 'Μετρητά' : 'Cash'}</option>
                                <option value="card">{isGreek ? 'Κάρτα' : 'Card'}</option>
                              </select>
                              <button
                                type="button"
                                onClick={handleCorrectPayment}
                                disabled={isCorrectingPayment}
                                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-black disabled:opacity-50"
                              >
                                {isCorrectingPayment ? '…' : (isGreek ? 'Αποθήκευση' : 'Save')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setPaymentEdit(null)}
                                disabled={isCorrectingPayment}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-[11px] font-bold"
                              >
                                {isGreek ? 'Άκυρο' : 'Cancel'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {mode === 'create' && form.paymentStatus !== 'PAID' ? (
              // New appointment: no payment buttons (QA #12). Payment is recorded on the saved
              // appointment, and only from its start time.
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                {isNewFormFuture
                  ? (isGreek ? 'Η πληρωμή καταχωρείται από την ώρα έναρξης του ραντεβού.' : 'Payments can be recorded from the appointment start time.')
                  : (isGreek ? 'Η πληρωμή καταχωρείται αφού αποθηκευτεί το ραντεβού.' : 'Payments can be recorded once the appointment is saved.')}
              </div>
            ) : mode === 'edit' && isFutureAppointment && form.paymentStatus !== 'PAID' ? (
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                {isGreek ? 'Η πληρωμή καταχωρείται από την ώρα έναρξης του ραντεβού.' : 'Payments can be recorded from the appointment start time.'}
              </div>
            ) : mode === 'edit' && isCancelledOrClosed && form.paymentStatus !== 'PAID' ? null : form.paymentStatus === 'PAID' ? (() => {
              const bookedByName = (existingAppointment as any)?.bookedByInfo?.name || 'System';
              // "Online" only when the money really came through the online gateway. A card
              // payment recorded at the clinic is NOT an online payment.
              const ONLINE_METHODS = ['viva_wallet', 'online_deposit'];
              const livePayments = (paymentSummary?.payments || []).filter(p => p.type !== 'void' && p.type !== 'refund' && p.status === 'completed');
              const lastPayment = livePayments[livePayments.length - 1];
              const methodKey = String(lastPayment?.method || existingAppointment?.paymentMethod || form.paymentMethod || '').toLowerCase();
              const isOnline = lastPayment
                ? Boolean(lastPayment.transactionReference) || ONLINE_METHODS.includes(methodKey)
                : ONLINE_METHODS.includes(methodKey);
              // Short method names, one per method used (a visit can be paid part cash, part card).
              const shortMethod = (key: string, online: boolean) =>
                online
                  ? 'Online'
                  : key === 'cash'
                    ? (isGreek ? 'Μετρητά' : 'Cash')
                    : key === 'card' || key === 'pos'
                      ? (isGreek ? 'Κάρτα' : 'Card')
                      : key === 'bank_transfer'
                        ? (isGreek ? 'Τραπεζική μεταφορά' : 'Bank transfer')
                        : key === 'gift_card'
                          ? (isGreek ? 'Δωροκάρτα' : 'Gift card')
                          : (isGreek ? 'Στο ιατρείο' : 'At the clinic');
              const methodLabel = livePayments.length
                ? Array.from(new Set(livePayments.map(p => {
                    const key = String(p.method || '').toLowerCase();
                    return shortMethod(key, Boolean(p.transactionReference) || ONLINE_METHODS.includes(key));
                  }))).join(' + ')
                : shortMethod(methodKey, isOnline);
              // Who recorded the payment (not who booked the appointment). Online payments have no one.
              const recordedByNames = Array.from(new Set(
                livePayments.map(p => String(p.recordedBy || '').trim()).filter(Boolean),
              ));
              const recordedByLabel = recordedByNames.length
                ? recordedByNames.join(', ')
                : !isOnline && !livePayments.length && bookedByName !== 'System' ? bookedByName : '';
              const paidAmt = paymentSummary
                ? Number(paymentSummary.paid || 0)
                : parseFloat(String(existingAppointment?.amountPaid ?? 0));
              return (
                <div className="flex items-center gap-3 p-4 rounded-xl border border-emerald-200 bg-emerald-50 mb-3">
                  <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                  <p className="text-[12px] font-black text-emerald-700 leading-snug">
                    {isGreek ? 'Εξοφλήθηκε' : 'Paid in full'}
                    {Number.isFinite(paidAmt) && paidAmt >= 0 ? ` €${paidAmt.toFixed(2)}` : ''}
                    {' – '}{methodLabel}
                    {recordedByLabel ? ` – ${isGreek ? 'Καταχώρησε' : 'Recorded by'}: ${recordedByLabel}` : ''}
                  </p>
                </div>
              );
            })() : (
              /* ── Collect Payment Card ── */
              <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 overflow-hidden">
                {/* Card header */}
                <div className="flex items-center gap-2 px-4 py-3 border-b border-emerald-100">
                  <CreditCard className="w-4 h-4 text-emerald-600" />
                  <p className="text-[13px] font-black text-emerald-800">
                    {isGreek ? 'Καταχώριση πληρωμής' : 'Record Payment'}
                  </p>
                  {mode === 'edit' && existingAppointment?.service?.name && (
                    <span className="ml-auto text-[11px] font-bold text-emerald-600 bg-emerald-100 px-2 py-0.5 rounded-full truncate max-w-[180px]">
                      {existingAppointment.service.name}
                    </span>
                  )}
                </div>

                <div className="px-4 py-4 space-y-4">
                  {/* Editable Amount input (defaults to the open balance) */}
                  <div>
                    <label className="block text-[10px] font-black text-emerald-700 uppercase tracking-widest mb-1.5">
                      {form.paymentStatus === 'PARTIALLY_PAID'
                        ? (isGreek ? 'Υπόλοιπο (€)' : 'Balance (€)')
                        : 'Amount (€)'} <span className="text-slate-400 font-medium normal-case tracking-normal">— editable</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={form.amount}
                      onChange={e => setForm(prev => ({ ...prev, amount: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-4 py-3 text-[22px] font-black text-slate-800 bg-white border-2 border-emerald-300 rounded-xl focus:outline-none focus:border-emerald-500 text-center tracking-wide transition-colors"
                    />
                    <p className="text-[10px] text-slate-400 text-center mt-1">
                      {isGreek ? `Συνολική χρέωση: €${total.toFixed(2)}` : `Total charged: €${total.toFixed(2)}`}
                    </p>
                  </div>

                  {/* CASH + CARD side by side */}
                  <div className="grid grid-cols-2 gap-3">
                    {/* CASH */}
                    <button
                      onClick={handlePayCash}
                      disabled={isSubmitting}
                      className="flex flex-col items-center gap-2 py-5 px-3 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white rounded-xl shadow-lg shadow-emerald-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed group cursor-pointer"
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-6 h-6 animate-spin" />
                      ) : (
                        <Banknote className="w-6 h-6" />
                      )}
                      <span className="text-[12px] font-black uppercase tracking-widest">
                        {isGreek ? 'Μετρητά' : 'Cash'}
                      </span>
                      <span className="text-[9px] text-emerald-100 text-center leading-tight">
                        {isGreek ? 'Καταχώριση πληρωμής' : 'Record Payment'}
                      </span>
                    </button>

                    {/* CARD */}
                    <button
                      onClick={handlePayCard}
                      disabled={isSubmitting}
                      className="flex flex-col items-center gap-2 py-5 px-3 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white rounded-xl shadow-lg shadow-indigo-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed group cursor-pointer"
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-6 h-6 animate-spin" />
                      ) : (
                        <CreditCard className="w-6 h-6" />
                      )}
                      <span className="text-[12px] font-black uppercase tracking-widest">
                        {isGreek ? 'Κάρτα' : 'Card'}
                      </span>
                      <span className="text-[9px] text-indigo-200 text-center leading-tight">
                        {isGreek ? 'Καταχώριση πληρωμής' : 'Record Payment'}
                      </span>
                    </button>
                  </div>

                  {/* Pay at Clinic option (it sets the appointment back to pending, so never on a completed one) */}
                  {!isCompleted && <button
                    onClick={handlePayAtVenue}
                    disabled={isSubmitting}
                    className="w-full py-2.5 bg-white border-2 border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-600 font-bold text-[11px] uppercase tracking-widest rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MapPin className="w-4 h-4" />
                    {isGreek ? 'Πληρωμή στην κλινική — Σε εκκρεμότητα' : 'Pay at Clinic — Payment Pending'}
                  </button>}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 bg-slate-50/50">
          {mode === 'edit' && !detailsLocked && !isSalesperson && (form.paymentStatus === 'UNPAID' || isAdmin) ? (
            <button
              onClick={handleDelete}
              disabled={isDeleting}
              className="flex items-center gap-2 px-4 py-2.5 text-[12px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              {isGreek ? 'Διαγραφή' : 'Delete'}
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2.5 text-[12px] font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {isGreek ? 'Κλείσιμο' : 'Close'}
            </button>
            {detailsLocked ? (
              <div className="flex items-center gap-1.5 px-4 py-2.5 bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-[11px] font-black uppercase tracking-wider">
                <Lock className="w-3.5 h-3.5" />
                {isGreek ? 'Ολοκληρωμένο & Κλειδωμένο' : 'Completed & Locked'}
              </div>
            ) : (
              <>
                {mode === 'edit' && !isCompleted && form.paymentStatus === 'PAID' && !isFutureAppointment && !isCancelledOrClosed && (
                  <button
                    onClick={() => handleSave('COMPLETED')}
                    disabled={isSubmitting}
                    className="px-5 py-2.5 text-[12px] font-black bg-gradient-to-r from-emerald-600 to-emerald-500 text-white rounded-xl shadow-lg shadow-emerald-200 hover:shadow-emerald-300 hover:scale-[1.01] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
                  >
                    {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    {isGreek ? 'Ολοκληρωμένο' : 'Complete Appointment'}
                  </button>
                )}
                <button
                  onClick={handleSave}
                  disabled={isSubmitting}
                  className={
                    mode === 'edit' && !isCompleted && form.paymentStatus === 'PAID' && !isFutureAppointment && !isCancelledOrClosed
                      ? 'px-4 py-2.5 text-[12px] font-black bg-white border border-emerald-300 text-emerald-700 rounded-xl hover:bg-emerald-50 transition-colors disabled:opacity-50 flex items-center gap-2 cursor-pointer'
                      : 'px-5 py-2.5 text-[12px] font-black bg-gradient-to-r from-emerald-600 to-emerald-500 text-white rounded-xl shadow-lg shadow-emerald-200 hover:shadow-emerald-300 hover:scale-[1.01] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer'
                  }
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {mode === 'create'
                    ? (isGreek ? 'Δημιουργία ραντεβού' : 'Create Appointment')
                    : (isGreek ? 'Αποθήκευση αλλαγών' : 'Save Changes')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body
  );
};

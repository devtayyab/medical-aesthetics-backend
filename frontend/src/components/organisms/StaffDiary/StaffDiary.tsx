import { AppointmentBalanceBox } from '@/components/crm/AppointmentBalanceBox';
import React, { useState, useEffect, useMemo } from 'react';
import { confirmDialog } from "@/components/molecules/ConfirmDialog";
import { PhoneInput } from '@/components/atoms/PhoneInput/PhoneInput';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
    ChevronLeft, ChevronRight, Plus, Clock, User, Users, Scissors, CheckCircle2,
    XCircle, AlertCircle, Calendar, CreditCard, X, Search, MapPin, Phone, ArrowLeft, Trash2, Lock
} from 'lucide-react';
import {
    format, startOfWeek, endOfWeek, addDays, eachDayOfInterval,
    startOfDay, isToday, addWeeks, subWeeks, subDays, setHours, setMinutes, parseISO
} from 'date-fns';
import { AppDispatch, RootState } from '@/store';
import {
    fetchClinicAppointments,
    updateAppointmentStatus,
    completeAppointment,
    setSelectedClinic,
    setSelectedDate,
    setSelectedTimeSlot,
    addService,
    clearBooking,
    recordAppointmentPayment,
} from '@/store/slices/bookingSlice';
import { fetchAvailability } from '@/store/slices/clinicSlice';
import { fetchClients } from '@/store/slices/clinicSlice';
import { createLead } from '@/store/slices/crmSlice';
import { Button } from '@/components/atoms/Button/Button';
import { crmAPI, clinicsAPI, bookingAPI, adminAPI } from '@/services/api';
import { getClinicLocalDate } from '@/utils/clinicTime';
import toast from 'react-hot-toast';
import { el as elLocale } from 'date-fns/locale';
import { useLanguage } from '@/hooks/useLanguage';

const statusLabels: Record<string, { label: string, labelEl: string, color: string, icon: any }> = {
    PENDING: { label: 'Booked', labelEl: 'Κλεισμένο', color: 'bg-blue-100 text-blue-700 border-blue-200', icon: Clock },
    CONFIRMED: { label: 'Confirmed', labelEl: 'Επιβεβαιωμένο', color: 'bg-emerald-100 text-emerald-700 border-emerald-200', icon: CheckCircle2 },
    ARRIVED: { label: 'Arrived', labelEl: 'Προσήλθε', color: 'bg-indigo-100 text-indigo-700 border-indigo-200', icon: User },
    IN_PROGRESS: { label: 'Started', labelEl: 'Σε εξέλιξη', color: 'bg-purple-100 text-purple-700 border-purple-200', icon: Scissors },
    NO_SHOW: { label: 'No-show', labelEl: 'Μη προσέλευση', color: 'bg-orange-100 text-orange-700 border-orange-200', icon: AlertCircle },
    CANCELLED: { label: 'Cancelled', labelEl: 'Ακυρωμένο', color: 'bg-red-100 text-red-700 border-red-200', icon: XCircle },
    COMPLETED: { label: 'Done', labelEl: 'Ολοκληρωμένο', color: 'bg-gray-100 text-gray-700 border-gray-200', icon: CheckCircle2 },
};

// Sanitize timezone: the DB may store the literal string "null" which must be treated as missing.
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

// Helper to reliably extract hour and minute in a specific timezone
const getClinicLocalTime = (dateStr: string, timezone?: string) => {
    const d = new Date(dateStr);
    const tz = sanitizeTz(timezone);
    try {
        const fmt = new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            hour: 'numeric',
            minute: 'numeric',
            hourCycle: 'h23', // 0-23, never 24, never AM/PM
        });
        const parts = fmt.formatToParts(d);
        const hourPart = parts.find(p => p.type === 'hour')?.value ?? '0';
        const minutePart = parts.find(p => p.type === 'minute')?.value ?? '0';
        const hour = parseInt(hourPart, 10);
        const minute = parseInt(minutePart, 10);
        return { hour: isNaN(hour) ? 0 : hour, minute: isNaN(minute) ? 0 : minute };
    } catch {
        // Last-resort fallback: use UTC (never browser-local) to avoid PKT offset errors
        return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
    }
};

const formatClinicTime = (dateStr: string, timezone?: string) => {
    const { hour, minute } = getClinicLocalTime(dateStr, timezone);
    return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
};

// Convert a local date + time string (in the clinic's timezone) to a UTC Date object.
const createClinicUTCDateTime = (localDate: Date, timeStr: string, timezone: string): Date => {
    const tz = sanitizeTz(timezone);
    // Use UTC getters since localDate comes from a date-only string parsed as UTC midnight.
    const yyyy = localDate.getUTCFullYear();
    const mm = String(localDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(localDate.getUTCDate()).padStart(2, '0');
    const isoString = `${yyyy}-${mm}-${dd}T${timeStr}:00`;
    let guess = new Date(isoString + 'Z');
    try {
        const fmt = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
            hourCycle: 'h23'
        });
        for (let i = 0; i < 4; i++) {
            const formatted = fmt.format(guess);
            const formattedParts = formatted.replace(/, /g, 'T');
            const formattedDate = new Date(formattedParts + 'Z');
            const targetDate = new Date(isoString + 'Z');
            const diff = targetDate.getTime() - formattedDate.getTime();
            if (Math.abs(diff) < 1000) break;
            guess = new Date(guess.getTime() + diff);
        }
    } catch (e) {
        console.error('[createClinicUTCDateTime] Invalid timezone:', tz, e);
        guess = new Date(isoString + 'Z');
    }
    return guess;
};

interface StaffDiaryProps { clinicId?: string; onNewAppointment?: () => void; }

export const StaffDiary: React.FC<StaffDiaryProps> = ({ clinicId, onNewAppointment: _onNewAppointment }) => {
    const dispatch = useDispatch<AppDispatch>();
    const navigate = useNavigate();
    const { appointments } = useSelector((state: RootState) => state.booking);
    const { availability } = useSelector((state: RootState) => state.clinic);
    const { user } = useSelector((state: RootState) => state.auth);
    const { clients, staff } = useSelector((state: RootState) => state.clinic);
    const { isGreek } = useLanguage();
    const t = (el: string, en: string) => (isGreek ? el : en);
    // Display-only date formatting (Greek names/order in Greek mode); never used for keys or API values.
    const dfLocale = isGreek ? { locale: elLocale } : undefined;
    const dayMonthFmt = isGreek ? 'd MMM' : 'MMM d';
    const weekdayDayMonthFmt = isGreek ? 'EEEE, d MMM' : 'EEEE, MMM d';


    const [viewDate, setViewDate] = useState(new Date());
    const [viewMode, setViewMode] = useState<'day' | 'week'>('week');
    const [selectedClinicId, setSelectedClinicId] = useState<string>(clinicId || 'all');

    useEffect(() => {
        if (clinicId) setSelectedClinicId(clinicId);
    }, [clinicId]);

    const isManager = user?.role === 'manager' || user?.role === 'admin' || user?.role === 'SUPER_ADMIN';
    const [selectedProviderId, setSelectedProviderId] = useState<string>(user?.id || 'all');

    // Drawers state
    const [isAddWizardOpen, setIsAddWizardOpen] = useState(false);
    const [isDetailDrawerOpen, setIsDetailDrawerOpen] = useState(false);

    // Detailed Appointment logic
    const [selectedApt, setSelectedApt] = useState<any>(null);
    const [isPaymentPrompt, setIsPaymentPrompt] = useState(false);
    const [paymentAmt, setPaymentAmt] = useState('');
    const [isEditingDuration, setIsEditingDuration] = useState(false);
    const [editedDuration, setEditedDuration] = useState(0);

    useEffect(() => {
        if (selectedApt) {
            const start = new Date(selectedApt.startTime);
            const end = new Date(selectedApt.endTime);
            const diff = Math.round((end.getTime() - start.getTime()) / 60000);
            setEditedDuration(diff > 0 ? diff : 30);
            setIsEditingDuration(false);
        }
    }, [selectedApt]);

    const [contextMenu, setContextMenu] = useState<{
        x: number;
        y: number;
        visible: boolean;
        date: Date;
        time: string;
    } | null>(null);

    // Wizard State
    const [wizardStep, setWizardStep] = useState(1);
    const [searchQuery, setSearchQuery] = useState('');
    const [wizardClient, setWizardClient] = useState<any>(null);
    const [wizardClinic, setWizardClinic] = useState<any>(null);
    const [availableClinics, setAvailableClinics] = useState<any[]>([]);
    const [wizardServices, setWizardServices] = useState<any[]>([]);
    const [wizardPrice, setWizardPrice] = useState<string>('');
    const [availableServices, setAvailableServices] = useState<any[]>([]);
    const [availableTimeSlots, setAvailableTimeSlots] = useState<any[]>([]);
    const [isLoadingSlots, setIsLoadingSlots] = useState(false);

    const [wizardDate, setWizardDate] = useState(new Date());
    const [wizardTime, setWizardTime] = useState(format(new Date(), 'HH:mm'));
    const [wizardProviderId, setWizardProviderId] = useState<string | null>(null);
    const [serviceSearchQuery, setServiceSearchQuery] = useState('');
    const [clinicSearchQuery, setClinicSearchQuery] = useState('');
    const [isClinicDropdownOpen, setIsClinicDropdownOpen] = useState(false);

    // Walk-in state
    const [isWalkIn, setIsWalkIn] = useState(false);
    const [walkInForm, setWalkInForm] = useState({ firstName: '', lastName: '', phone: '' });

    // Drawer Services
    const [drawerServices, setDrawerServices] = useState<any[]>([]);

    useEffect(() => {
        if (isDetailDrawerOpen && selectedApt?.clinicId) {
            clinicsAPI.getServices(selectedApt.clinicId).then(res => {
                setDrawerServices(res.data);
            }).catch(console.error);
        }
    }, [isDetailDrawerOpen, selectedApt?.clinicId]);

    const [isEditingService, setIsEditingService] = useState(false);
    const [editPrice, setEditPrice] = useState<string>('');
    const [editServices, setEditServices] = useState<any[]>([]);
    const [allAvailableServices, setAllAvailableServices] = useState<any[]>([]);

    useEffect(() => {
        if (availableClinics.length > 0 && allAvailableServices.length === 0) {
            Promise.all(availableClinics.map(c =>
                clinicsAPI.getServices(c.id).then(res => res.data.map((s: any) => ({ ...s, clinicName: c.name })))
            )).then(results => {
                setAllAvailableServices(results.flat());
            }).catch(console.error);
        }
    }, [availableClinics]);

    // Fetch Base Clinic on Load
    useEffect(() => {
        const init = async () => {
            try {
                const res = await crmAPI.getAccessibleClinics();
                if (res.data) {
                    setAvailableClinics(res.data);
                    if (res.data.length > 0 && selectedClinicId === 'all') {
                        // Keep 'all' for managers/admins, but maybe default to first clinic for others
                    }
                }
            } catch (e) {
                console.error("Failed loading clinic/services", e);
            }
        };
        init();
    }, [user]);

    const currentFilters = useMemo(() => {
        const filters: any = {};
        if (!isManager && (user?.role as string) !== 'doctor') {
            filters.providerId = user?.id;
        } else if (isManager && selectedProviderId !== 'all') {
            filters.providerId = selectedProviderId;
        }
        if (viewMode === 'week') {
            filters.startDate = format(startOfWeek(viewDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
            filters.endDate = format(endOfWeek(viewDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
        } else {
            filters.date = format(viewDate, 'yyyy-MM-dd');
        }
        if (selectedClinicId !== 'all') {
            filters.clinicId = selectedClinicId;
        }
        return filters;
    }, [user, selectedClinicId, selectedProviderId, viewDate, viewMode, isManager]);

    useEffect(() => {
        if (selectedClinicId !== 'all') {
            dispatch(fetchAvailability({
                clinicId: selectedClinicId,
                date: format(viewDate, 'yyyy-MM-dd'),
                serviceId: 'all'
            } as any));
        } else if (availableClinics.length > 0) {
            // For 'all' clinics, we might want to fetch availability for each or a combined view
            // For now, let's at least fetch for the first one or skip if too complex
        }

        dispatch(fetchClinicAppointments(currentFilters));
    }, [dispatch, currentFilters, availableClinics, selectedClinicId, viewDate]);

    useEffect(() => {
        if (searchQuery.length > 2) {
            dispatch(fetchClients({ search: searchQuery } as any));
        }
    }, [searchQuery, dispatch]);

    // Fetch Slots when Service/Date changes in Wizard Step 2
    useEffect(() => {
        if (wizardStep !== 2 || !wizardClinic || wizardServices.length === 0) return;

        const fetchSlots = async () => {
            setIsLoadingSlots(true);
            try {
                const res = await bookingAPI.getAvailability({
                    clinicId: wizardClinic.id,
                    serviceId: wizardServices[0].id,
                    date: format(wizardDate, 'yyyy-MM-dd')
                });
                setAvailableTimeSlots(res.data.slots || res.data || []);
            } catch (err) {
                console.error("Failed to fetch slots", err);
            } finally {
                setIsLoadingSlots(false);
            }
        };
        fetchSlots();
    }, [wizardStep, wizardClinic, wizardServices, wizardDate]);

    const weekDays = useMemo(() => {
        if (viewMode === 'day') return [startOfDay(viewDate)];
        return eachDayOfInterval({
            start: startOfWeek(viewDate, { weekStartsOn: 1 }),
            end: endOfWeek(viewDate, { weekStartsOn: 1 })
        });
    }, [viewDate, viewMode]);

    const hours = Array.from({ length: 24 }, (_, i) => i);

    const weeklyStats = useMemo(() => {
        const stats = {
            booked: 0,
            done: 0,
            noShow: 0,
            cancelled: 0,
            returned: 0
        };


        appointments.forEach(apt => {
            // Bucket by the appointment's CLINIC-local date so these counts match the
            // day columns below (which are also positioned in clinic tz) instead of the
            // browser timezone — otherwise the "Booked" count disagrees with the number
            // of cards actually rendered for the week/day.
            const tz = (apt as any).clinic?.timezone || 'Europe/Athens';
            const aptDateStr = getClinicLocalDate(apt.startTime, tz);
            let isInView = false;
            if (viewMode === 'week') {
                const weekStartStr = format(startOfWeek(viewDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
                const weekEndStr = format(endOfWeek(viewDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
                if (aptDateStr >= weekStartStr && aptDateStr <= weekEndStr) isInView = true;
            } else {
                if (aptDateStr === format(viewDate, 'yyyy-MM-dd')) isInView = true;
            }

            if (isInView) {
                stats.booked++;
                if (apt.status === 'COMPLETED' || apt.status === 'EXECUTED') stats.done++;
                if (apt.status === 'NO_SHOW') stats.noShow++;
                if (apt.status === 'CANCELLED') stats.cancelled++;
                if ((apt as any).isReturned) stats.returned++;
            }
        });

        return stats;
    }, [appointments, viewDate, viewMode]);

    const handleOpenWizard = async (initialDate?: Date, initialTimeStr?: string) => {
        if (initialDate) setWizardDate(initialDate);
        if (initialTimeStr) setWizardTime(initialTimeStr);
        setWizardStep(1);
        setWizardClient(null);
        setWizardServices([]);
        setIsWalkIn(false);
        setWalkInForm({ firstName: '', lastName: '', phone: '' });
        if (selectedProviderId && selectedProviderId !== 'all') {
            setWizardProviderId(selectedProviderId);
        } else {
            setWizardProviderId('');
        }

        // Default clinic to the selected one in the view if not 'all'
        if (selectedClinicId !== 'all') {
            const clinic = availableClinics.find(c => c.id === selectedClinicId);
            if (clinic) {
                setWizardClinic(clinic);
                try {
                    const srvRes = await clinicsAPI.getServices(clinic.id);
                    setAvailableServices(srvRes.data);
                } catch (err) {
                    console.error(err);
                }
            }
        } else if (availableClinics.length > 0) {
            setWizardClinic(availableClinics[0]);
            try {
                const srvRes = await clinicsAPI.getServices(availableClinics[0].id);
                setAvailableServices(srvRes.data);
            } catch (err) {
                console.error(err);
            }
        }

        setIsAddWizardOpen(true);
    };

    const handleCreateBooking = async () => {
        let clientId = wizardClient ? wizardClient.id : null;
        let clientData = wizardClient || {};

        if (isWalkIn) {
            // Create minor contact without generating fake placeholder/walkin.local emails
            const leadRes = await dispatch(createLead({
                source: 'walk_in',
                firstName: walkInForm.firstName,
                lastName: walkInForm.lastName,
                phone: walkInForm.phone,
                email: undefined,
                status: 'new'
            })).unwrap();
            clientId = leadRes.id;
            clientData = leadRes;
        }

        if (!clientId || wizardServices.length === 0 || !wizardClinic) return;

        // The wizardDate and wizardTime represent the date and time in the CLINIC'S timezone.
        // We need to convert this to the correct UTC timestamp.
        const tz = sanitizeTz(wizardClinic.timezone);
        
        try {
            let currentStartTime = createClinicUTCDateTime(wizardDate, wizardTime, tz);

            const trimmedPrice = wizardPrice.trim();
            const parsedWizardPrice = trimmedPrice !== '' ? Number(trimmedPrice) : undefined;
            if (parsedWizardPrice !== undefined && (!Number.isFinite(parsedWizardPrice) || parsedWizardPrice < 0)) {
                toast.error(t("Εισαγάγετε έγκυρη τιμή (€0 ή μεγαλύτερη).", "Please enter a valid price (€0 or higher)."));
                return;
            }

            const primaryService = wizardServices[0];
            const additionalServiceIds = wizardServices.slice(1).map(s => s.id);
            const totalDuration = wizardServices.reduce((sum, s) => sum + Number(s.durationMinutes || s.duration || 30), 0);
            const currentEndTime = new Date(currentStartTime.getTime() + totalDuration * 60000);

            await bookingAPI.createAppointment({
                clientId: clientId!,
                clinicId: wizardClinic.id,
                serviceId: primaryService.id,
                additionalServiceIds: additionalServiceIds.length > 0 ? additionalServiceIds : undefined,
                providerId: wizardProviderId || undefined,
                startTime: currentStartTime.toISOString(),
                endTime: currentEndTime.toISOString(),
                status: 'PENDING',
                bookedById: user?.id,
                ...(parsedWizardPrice !== undefined ? { totalAmount: parsedWizardPrice } : {}),
            });

            setIsAddWizardOpen(false);
            dispatch(fetchClinicAppointments(currentFilters));

            // Reset wizard
            setWizardStep(1);
            setWizardClient(null);
            setWizardServices([]);
            setWizardPrice('');
            setWizardTime("10:00");
        } catch (error) {
            console.error(error);
            toast.error(t("Η κράτηση του ραντεβού απέτυχε.", "Failed to book appointment."));
        }
    };

    const handleStatusUpdate = async (id: string, st: string) => {
        if (selectedApt?.status === 'COMPLETED' || selectedApt?.status === 'EXECUTED') {
            toast.error(t("Τα ολοκληρωμένα ραντεβού είναι κλειδωμένα και δεν μπορούν να τροποποιηθούν.", "Completed appointments are locked and cannot be modified."));
            return;
        }
        if (st === 'COMPLETED') {
            setIsPaymentPrompt(true);
            return;
        }
        await dispatch(updateAppointmentStatus({ id, status: st }));
        setSelectedApt({ ...selectedApt, status: st });
        dispatch(fetchClinicAppointments(currentFilters));
    };

    const resolvePaymentAmount = (raw: string, apt: any) => {
        const trimmed = String(raw ?? '').trim();
        if (trimmed !== '') {
            const parsed = Number(trimmed);
            if (Number.isFinite(parsed) && parsed >= 0) return parsed;
        }
        return calculateAptTotal(apt);
    };

    const handleRecordPayment = async () => {
        if (!selectedApt) return;
        try {
            const amountValue = resolvePaymentAmount(paymentAmt, selectedApt);
            await dispatch(recordAppointmentPayment({
                id: selectedApt.id,
                data: {
                    amount: amountValue,
                    method: 'cash', // 'venue' is not a DB enum — use cash as proxy for pay-at-venue
                    notes: amountValue === 0 ? 'Settled at €0 (Cash)' : 'Pay at Venue — client will pay on arrival'
                }
            })).unwrap();
            setIsPaymentPrompt(false);
            setIsDetailDrawerOpen(false);
            dispatch(fetchClinicAppointments(currentFilters));
            toast.success(t("Επιβεβαιώθηκε — ο πελάτης θα πληρώσει στην κλινική!", "Confirmed — client will pay at venue!"));
        } catch (err) {
            console.error(err);
            toast.error(t("Η καταχώριση απέτυχε. Ελέγξτε τη σύνδεσή σας.", "Failed to record. Please verify connection."));
        }
    };

    const handleCompletePayment = async () => {
        if (!selectedApt) return;
        try {
            const amountValue = resolvePaymentAmount(paymentAmt, selectedApt);
            await dispatch(completeAppointment({
                id: selectedApt.id,
                data: {
                    amountPaid: amountValue,
                    amountReceivedNow: amountValue,
                    paymentMethod: 'cash', // Cash collected in person — always lowercase for DB enum
                    serviceExecuted: true,
                    treatmentDetails: {
                        patientCame: true,
                        notes: 'Cash collected via Sales Calendar'
                    }
                }
            })).unwrap();
            setIsPaymentPrompt(false);
            setIsDetailDrawerOpen(false);
            dispatch(fetchClinicAppointments(currentFilters));
            toast.success(t("Εισπράχθηκαν μετρητά — το ραντεβού ολοκληρώθηκε!", "Cash collected — appointment completed!"));
        } catch (err) {
            console.error(err);
            toast.error(t("Η ολοκλήρωση της πληρωμής απέτυχε. Ελέγξτε το ποσό και τη σύνδεσή σας.", "Checkout incomplete. Please verify amount and connection."));
        }
    };

    const handleCardCompletePayment = async () => {
        if (!selectedApt) return;
        try {
            const amountValue = resolvePaymentAmount(paymentAmt, selectedApt);
            await dispatch(completeAppointment({
                id: selectedApt.id,
                data: {
                    amountPaid: amountValue,
                    amountReceivedNow: amountValue,
                    paymentMethod: 'card',
                    serviceExecuted: true,
                    treatmentDetails: {
                        patientCame: true,
                        notes: 'Card collected via Sales Calendar'
                    }
                }
            })).unwrap();
            setIsPaymentPrompt(false);
            setIsDetailDrawerOpen(false);
            dispatch(fetchClinicAppointments(currentFilters));
            toast.success(t("Η πληρωμή με κάρτα καταχωρίστηκε — το ραντεβού ολοκληρώθηκε!", "Card payment recorded — appointment completed!"));
        } catch (err) {
            console.error(err);
            toast.error(t("Η ολοκλήρωση της πληρωμής απέτυχε. Ελέγξτε το ποσό και τη σύνδεσή σας.", "Checkout incomplete. Please verify amount and connection."));
        }
    };

    const calculateAptTotal = (apt: any) => {
        if (apt.totalAmount != null && !isNaN(parseFloat(apt.totalAmount)) && parseFloat(apt.totalAmount) >= 0) {
            return parseFloat(apt.totalAmount);
        }
        let total = parseFloat(apt.service?.price) || 0;
        if (apt.additionalServiceIds?.length > 0) {
            apt.additionalServiceIds.forEach((id: string) => {
                const srv = allAvailableServices.find(s => s.id === id) || drawerServices.find(s => s.id === id);
                if (srv) total += parseFloat(srv.price) || 0;
            });
        }
        return total;
    };

    const openAptDetails = (apt: any) => {
        setSelectedApt(apt);
        setIsPaymentPrompt(false);
        setPaymentAmt(calculateAptTotal(apt).toString() || '');
        setIsDetailDrawerOpen(true);
    };

    const handleUnblockSlot = async (slotId: string) => {
        if (!(await confirmDialog({ message: t("Είστε βέβαιοι ότι θέλετε να καταργήσετε αυτή την αποκλεισμένη ώρα;", "Are you sure you want to remove this blocked time?"), danger: true }))) return;
        try {
            await adminAPI.unblockSlot(slotId);
            toast.success(t("Ο αποκλεισμός της ώρας καταργήθηκε επιτυχώς!", "Time slot unblocked successfully!"));
            // Refresh appointments
            dispatch(fetchClinicAppointments(currentFilters));
            // Refresh availability if a clinic is selected
            if (selectedClinicId !== 'all') {
                dispatch(fetchAvailability({
                    clinicId: selectedClinicId,
                    date: format(viewDate, 'yyyy-MM-dd'),
                    serviceId: 'all'
                } as any));
            }
        } catch (err: any) {
            toast.error(err.response?.data?.message || t("Η κατάργηση του αποκλεισμού απέτυχε", "Failed to unblock slot"));
            console.error("Failed to unblock slot", err);
        }
    };

    return (
        <div className="flex h-full w-full bg-gray-50 relative overflow-hidden rounded-xl border border-gray-200 shadow-sm">
            {/* Left Sidebar: Team List - MANAGER ONLY */}
            {/* Team List Sidebar - Visible for Managers and Salespeople (to see all) */}
            <div className="w-48 bg-white border-r border-gray-100 flex flex-col hidden lg:flex">
                <div className="p-4 border-b border-gray-100 bg-gray-50/50">
                    <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest leading-none mb-1">{t('Το πρόγραμμά μου', 'MY SCHEDULE')}</h3>
                    <p className="text-[9px] text-gray-500 font-bold uppercase">{(staff || []).length + 1} {t('Ενεργοί', 'ACTIVE')}</p>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scrollbar">

                    {isManager && (
                        <>
                            <div
                                onClick={() => setSelectedProviderId('all')}
                                className={`p-2 rounded-lg cursor-pointer transition-all flex items-center gap-2 ${selectedProviderId === 'all' ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-100 font-black' : 'hover:bg-gray-50 text-gray-500 font-medium'}`}
                            >
                                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] ${selectedProviderId === 'all' ? 'bg-indigo-400' : 'bg-indigo-100'}`}>
                                    <Users className={`w-3 h-3 ${selectedProviderId === 'all' ? 'text-white' : 'text-indigo-600'}`} />
                                </div>
                                <span className="text-xs truncate">{t('Όλο το προσωπικό', 'Full Roster')}</span>
                            </div>

                            {(staff || []).filter(s => s.id !== user?.id).map(s => (
                                <div
                                    key={s.id}
                                    onClick={() => setSelectedProviderId(s.id)}
                                    className={`p-2 rounded-lg cursor-pointer transition-all flex items-center gap-2 group ${selectedProviderId === s.id ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-100 font-black' : 'hover:bg-gray-50 text-gray-500 font-medium'}`}
                                >
                                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] ${selectedProviderId === s.id ? 'bg-indigo-400' : 'bg-indigo-100 text-indigo-700'}`}>{s.firstName?.[0]}</div>
                                    <span className="text-xs truncate">{s.firstName}</span>
                                </div>
                            ))}
                            <div className="h-px bg-gray-100 my-2 mx-2" />
                        </>
                    )}

                    <div
                        onClick={() => setSelectedProviderId(user?.id || '')}
                        className={`p-2 rounded-lg cursor-pointer transition-all flex items-center gap-2 group ${selectedProviderId === user?.id ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-100 font-black' : 'hover:bg-gray-50 text-gray-500 font-medium'}`}
                    >
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] ${selectedProviderId === user?.id ? 'bg-indigo-400' : 'bg-indigo-100'}`}>{user?.firstName?.[0]}</div>
                        <span className="text-xs truncate">{t('Εγώ', 'Me')}</span>
                    </div>
                </div>
            </div>

            {/* Main Calendar View */}
            <div className={`flex flex-col flex-1 transition-all duration-300 ${isAddWizardOpen || (isDetailDrawerOpen && selectedApt) ? 'mr-96 lg:mr-[400px]' : ''}`}>
                <div className="bg-white border-b border-gray-200 z-10 sticky top-0">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between px-4 lg:px-6 py-4 gap-4">
                        <div className="flex items-center gap-3">
                            <div className="size-10 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600">
                                <Calendar className="w-5 h-5" />
                            </div>
                            <div>
                                <h1 className="text-lg lg:text-xl font-black text-gray-900 tracking-tight flex items-center gap-2">
                                    {t('Πρόγραμμα κλινικής', 'Clinic Schedule')}
                                    <span className="hidden sm:inline-block text-[8px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-black">LIVE</span>
                                </h1>
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">{t('Λειτουργία & Πρόγραμμα', 'Operations & Schedule')}</p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 lg:gap-4">
                            <div className="flex items-center gap-2 bg-gray-50 border border-gray-100 rounded-lg p-1 w-full sm:w-auto">
                                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setViewDate(d => viewMode === 'week' ? subWeeks(d, 1) : subDays(d, 1))}>
                                    <ChevronLeft className="w-4 h-4" />
                                </Button>
                                <span className="text-[11px] font-black text-gray-700 min-w-[120px] text-center uppercase">
                                    {viewMode === 'week'
                                        ? `${format(weekDays[0], dayMonthFmt, dfLocale)} - ${format(weekDays[weekDays.length - 1], dayMonthFmt, dfLocale)}`
                                        : format(viewDate, weekdayDayMonthFmt, dfLocale)}
                                </span>
                                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setViewDate(d => viewMode === 'week' ? addWeeks(d, 1) : addDays(d, 1))}>
                                    <ChevronRight className="w-4 h-4" />
                                </Button>
                            </div>

                            <div className="flex-1 sm:flex-none">
                                <select
                                    value={selectedClinicId}
                                    onChange={(e) => setSelectedClinicId(e.target.value)}
                                    className="w-full bg-gray-50 border border-gray-100 text-gray-900 rounded-lg px-3 py-2 text-[10px] font-black uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all cursor-pointer appearance-none pr-8"
                                    style={{ backgroundImage: `url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236366f1' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e")`, backgroundPosition: `right 0.5rem center`, backgroundRepeat: `no-repeat`, backgroundSize: `1.2em 1.2em` }}
                                >
                                    <option value="all">{t('Όλες οι κλινικές', 'Global (All Clinics)')}</option>
                                    {availableClinics.map(c => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="flex gap-1 items-center bg-gray-100 p-1 rounded-lg">
                                <button onClick={() => setViewMode('day')} className={`px-3 py-1.5 text-[10px] font-black uppercase rounded-md transition-all ${viewMode === 'day' ? 'bg-white shadow-sm text-indigo-600 px-4' : 'text-gray-400'}`}>{t('Ημέρα', 'Day')}</button>
                                <button onClick={() => setViewMode('week')} className={`px-3 py-1.5 text-[10px] font-black uppercase rounded-md transition-all ${viewMode === 'week' ? 'bg-white shadow-sm text-indigo-600 px-4' : 'text-gray-400'}`}>{t('Εβδομάδα', 'Week')}</button>
                            </div>

                            <Button onClick={() => handleOpenWizard()} className="bg-black text-[#CBFF38] hover:bg-zinc-800 font-black uppercase text-[10px] h-10 px-4 gap-2 shadow-xl shadow-lime-500/10 border-0">
                                <Plus className="w-4 h-4" /> <span className="hidden sm:inline">{t('Νέο ραντεβού', 'Add Apt')}</span>
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Weekly Stats Header */}
                <div className="bg-white border-b border-gray-100 px-4 lg:px-6 py-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    <div className="flex flex-col p-2 bg-gray-50 rounded-lg border border-gray-100">
                        <span className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1">{t('Κλεισμένα', 'Booked')}</span>
                        <span className="text-sm font-black text-gray-900 leading-none">{weeklyStats.booked}</span>
                    </div>
                    <div className="flex flex-col p-2 bg-emerald-50 rounded-lg border border-emerald-100">
                        <span className="text-[8px] font-black text-emerald-600 uppercase tracking-widest mb-1">{t('Ολοκληρωμένα', 'Done')}</span>
                        <span className="text-sm font-black text-emerald-700 leading-none">{weeklyStats.done}</span>
                    </div>
                    <div className="flex flex-col p-2 bg-orange-50 rounded-lg border border-orange-100">
                        <span className="text-[8px] font-black text-orange-600 uppercase tracking-widest mb-1">{t('Μη προσέλευση', 'No-show')}</span>
                        <span className="text-sm font-black text-orange-700 leading-none">{weeklyStats.noShow}</span>
                    </div>
                    <div className="flex flex-col p-2 bg-red-50 rounded-lg border border-red-100">
                        <span className="text-[8px] font-black text-red-600 uppercase tracking-widest mb-1">{t('Ακυρωμένα', 'Canceled')}</span>
                        <span className="text-sm font-black text-red-700 leading-none">{weeklyStats.cancelled}</span>
                    </div>
                    <div className="flex flex-col p-2 bg-blue-50 rounded-lg border border-blue-100">
                        <span className="text-[8px] font-black text-blue-600 uppercase tracking-widest mb-1">{t('Επανερχόμενοι', 'Returned')}</span>
                        <span className="text-sm font-black text-blue-700 leading-none">{weeklyStats.returned}</span>
                    </div>
                </div>

                {/* Calendar Grid */}
                <div className="flex-1 overflow-auto flex bg-white relative">
                    <div className="w-16 flex-shrink-0 border-r border-gray-100 bg-gray-50/50 pt-12 sticky left-0 z-20">
                        {hours.map(hour => (
                            <div key={hour} className="h-16 relative">
                                <span className="absolute -top-2 w-full text-center text-[10px] font-bold text-gray-400 bg-gray-50/50">
                                    {hour.toString().padStart(2, '0')}:00
                                </span>
                            </div>
                        ))}
                    </div>

                    <div className={`flex-1 grid ${viewMode === 'week' ? 'grid-cols-7' : 'grid-cols-1'} min-w-[800px] relative`}>
                        {weekDays.map(day => (
                            <div key={day.toISOString()} className={`relative border-r border-gray-100 ${isToday(day) ? 'bg-indigo-50/20' : ''}`}>
                                <div className="h-12 border-b border-gray-100 flex flex-col items-center justify-center sticky top-0 bg-white/95 backdrop-blur-sm z-10">
                                    <span className={`text-[10px] font-bold uppercase ${isToday(day) ? 'text-indigo-600' : 'text-gray-500'}`}>{format(day, 'EEE', dfLocale)}</span>
                                    <span className={`text-base font-black ${isToday(day) ? 'text-indigo-700' : 'text-gray-900'}`}>{format(day, 'd')}</span>
                                </div>
                                <div className="relative h-[1536px]"> {/* 24 * 64px = 1536px */}
                                    {hours.map(hour => {
                                        const dayName = format(day, 'EEEE').toLowerCase();
                                        const bh = availability?.businessHours?.[dayName];
                                        let isClosed = false;
                                        if (bh) {
                                            const [openH] = bh.open.split(':').map(Number);
                                            const [closeH] = bh.close.split(':').map(Number);
                                            if (!bh.isOpen || hour < openH || hour >= closeH) {
                                                isClosed = true;
                                            }
                                        }

                                        return (
                                            <div
                                                key={hour}
                                                className={`h-16 border-b border-gray-50/50 w-full hover:bg-indigo-50/10 cursor-alias relative ${isClosed ? 'bg-gray-100/50 pattern-diagonal-lines' : ''}`}
                                                onClick={(e) => {
                                                    if (isClosed) return;
                                                    handleOpenWizard(day, `${hour.toString().padStart(2, '0')}:00`);
                                                }}
                                            >
                                                {isClosed && hour === 12 && (
                                                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                                        <span className="text-[10px] font-bold text-gray-400 rotate-[-15deg] uppercase tracking-widest">{t('Κλειστά', 'Closed')}</span>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {appointments.filter(a => {
                                        // Use clinic-local date so the column the appointment lands in
                                        // matches the date shown in the card label (formatClinicTime).
                                        const tz = (a as any).clinic?.timezone || 'Europe/Athens';
                                        const d = new Date(a.startTime);
                                        let aptDateStr: string;
                                        try {
                                            const fmt = new Intl.DateTimeFormat('en-CA', {
                                                timeZone: tz,
                                                year: 'numeric',
                                                month: '2-digit',
                                                day: '2-digit',
                                            });
                                            aptDateStr = fmt.format(d); // yields "YYYY-MM-DD" from en-CA locale
                                        } catch {
                                            // fallback: browser-local
                                            aptDateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
                                        }
                                        const colDateStr = format(day, 'yyyy-MM-dd');
                                        return colDateStr === aptDateStr;
                                    }).map(apt => {
                                        const clinicTz = apt.clinic?.timezone || 'Europe/Athens';
                                        const { hour: startHour, minute: startMinute } = getClinicLocalTime(apt.startTime, clinicTz);
                                        const top = startHour * 64 + (startMinute / 60) * 64;

                                        const start = parseISO(apt.startTime);
                                        const end = parseISO(apt.endTime);
                                        const durationHours = (end.getTime() - start.getTime()) / 3600000;
                                        const height = Math.max(durationHours * 64, 45); // Minimum height for visibility
                                        const normalizedStatus = (apt.status || 'PENDING').toUpperCase();
                                        const style = statusLabels[normalizedStatus] || statusLabels.PENDING;
                                        const Icon = style.icon;

                                        if (apt.isBlocked) {
                                            return (
                                                <div
                                                    key={apt.id}
                                                    onClick={(e) => { e.stopPropagation(); handleUnblockSlot(apt.id); }}
                                                    className="absolute left-1 right-1 rounded-md border-2 border-dashed border-orange-200 bg-orange-50/40 z-10 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-orange-100/50 hover:border-orange-300 transition-all group"
                                                    style={{ top, height }}
                                                    title={t(`Αποκλεισμένο: ${apt.displayName || apt.serviceName || 'Χωρίς αιτιολογία'}. Κάντε κλικ για κατάργηση του αποκλεισμού.`, `Blocked: ${apt.displayName || apt.serviceName || 'No reason'}. Click to unblock.`)}
                                                >
                                                    <div className="flex flex-col items-center justify-center p-1 text-center">
                                                        <span className="text-[8px] font-black text-orange-600 uppercase tracking-tighter leading-none">{t('Δεσμευμένο', 'BLOCKED')}</span>
                                                        {height > 40 && <span className="text-[7px] font-bold text-orange-500/70 truncate w-full px-1">{apt.displayName || apt.serviceName || t('Μη διαθέσιμο', 'Unavailable')}</span>}
                                                    </div>
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleUnblockSlot(apt.id);
                                                        }}
                                                        className="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded-md text-orange-600 hover:text-red-600 hover:bg-orange-100/80 transition-all z-20 opacity-70 group-hover:opacity-100"
                                                        title={t('Διαγραφή αποκλεισμένης ώρας', 'Delete blocked time')}
                                                    >
                                                        <Trash2 size={12} className="stroke-[2.5]" />
                                                    </button>
                                                </div>
                                            );
                                        }

                                        return (
                                            <div
                                                key={apt.id}
                                                onClick={(e) => { e.stopPropagation(); openAptDetails(apt); }}
                                                className={`absolute left-0 right-1 rounded-r-md border-l-[3px] border-l-current shadow-sm cursor-pointer group hover:shadow-md hover:scale-[1.01] z-20 overflow-visible transition-all flex flex-col p-1.5 ${style.color.split(' ').slice(0, 2).join(' ')}`}
                                                style={{ top, height }}
                                            >
                                                {/* Tooltip Preview on Hover */}
                                                <div className="absolute left-full ml-2 w-48 bg-white border border-gray-200 rounded-xl shadow-2xl p-4 z-[100] hidden group-hover:block transition-all duration-300 pointer-events-none transform -translate-y-1/2 top-1/2">
                                                    <div className="flex justify-between items-start border-b border-gray-100 pb-2 mb-2">
                                                        <div className="flex items-center gap-1.5 text-indigo-600">
                                                            <Clock size={12} strokeWidth={3} />
                                                            <span className="text-[10px] font-black">{formatClinicTime(apt.startTime, apt.clinic?.timezone)} – {formatClinicTime(apt.endTime, apt.clinic?.timezone)}</span>
                                                        </div>
                                                        <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded-full ${style.color.split(' ')[0]} ${style.color.split(' ')[1]}`}>{isGreek ? style.labelEl : style.label}</span>
                                                    </div>
                                                    <div className="space-y-1">
                                                        <p className="text-xs font-black text-gray-900">{apt.client?.firstName} {apt.client?.lastName}</p>
                                                        <p className="text-[10px] text-gray-500 flex items-center gap-1 leading-none mb-2">
                                                            <Phone size={10} className="text-gray-400" /> {apt.client?.phone || t('Χωρίς τηλέφωνο', 'No phone')}
                                                        </p>
                                                        <div className="flex justify-between items-center text-[10px] text-gray-700 font-bold bg-gray-50 p-2 rounded-lg border border-gray-100">
                                                            <span className="truncate w-2/3">{apt.additionalServiceIds?.length > 0 ? `${apt.service?.treatment?.name || apt.service?.name} + ${apt.additionalServiceIds.length}` : (apt.service?.treatment?.name || apt.service?.name)}</span>
                                                            <span className="text-emerald-700 font-black">€{apt.totalAmount ?? apt.service?.price}</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex items-start gap-1">
                                                    <span className={`text-[10px] font-bold opacity-75`}>{formatClinicTime(apt.startTime, apt.clinic?.timezone)}</span>
                                                    <span className="text-[10px] font-black leading-tight flex-1">
                                                        {apt.client?.firstName} {apt.client?.lastName}
                                                        {(apt as any).isReturned && <span className="ml-1 text-[7px] px-1 rounded bg-black/10 font-black">{t('ΕΠΑΝ', 'RET')}</span>}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}



                                    {isToday(day) && (
                                        <div
                                            className="absolute left-0 right-0 border-t-2 border-red-500 z-30 pointer-events-none"
                                            style={{
                                                top: (new Date().getHours() * 64) + (new Date().getMinutes() / 60 * 64)
                                            }}
                                        >
                                            <div className="absolute -left-1 -top-1 w-2 h-2 rounded-full bg-red-500" />
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Appointment Creation Wizard Drawer - Minimal & Compact */}
            {isAddWizardOpen && (
                <div className="fixed top-0 right-0 w-full sm:w-[450px] h-screen bg-white border-l border-slate-200 shadow-[-10px_0_50px_rgba(0,0,0,0.1)] flex flex-col z-[1000] animate-in slide-in-from-right transition-all duration-300">
                    <div className="flex items-center justify-between p-4 border-b border-gray-100 bg-gray-50">
                        <div className="flex flex-col">
                            <h2 className="text-lg font-black text-gray-900 leading-none">{t('Νέα κράτηση', 'New Booking')}</h2>
                            <span className="text-[10px] font-bold text-gray-400 mt-1 uppercase tracking-widest">{t(`Βήμα ${wizardStep} από 2`, `Wizard Step ${wizardStep} of 2`)}</span>
                        </div>
                        <button onClick={() => setIsAddWizardOpen(false)} className="p-1 text-gray-400 hover:text-red-500 rounded hover:bg-gray-100"><X size={20} /></button>
                    </div>

                    <div className="flex px-5 py-3 border-b border-gray-100 bg-white items-center text-[10px] font-black text-gray-400 gap-2 uppercase tracking-widest">
                        <span className={wizardStep === 1 ? 'text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100' : 'px-2'}>{t('01. Στοιχεία', '01. Identity')}</span>
                        <div className="h-[1px] w-4 bg-slate-200"></div>
                        <span className={wizardStep === 2 ? 'text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100' : 'px-2'}>{t('02. Προγραμματισμός', '02. Logistics')}</span>
                    </div>

                    <div className="flex-1 overflow-y-auto custom-scrollbar">
                        {wizardStep === 1 && (
                            <div className="flex flex-col h-full divide-y divide-slate-100">
                                {/* Section 1: Client Selection */}
                                <div className="p-5 space-y-4 bg-slate-50/50">
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-[0.15em]">{t('Προφίλ ασθενούς', 'Patient Profile')}</label>
                                        <div className="flex gap-1 p-0.5 bg-slate-200 rounded-lg">
                                            <button onClick={() => setIsWalkIn(false)} className={`text-[9px] font-black px-3 py-1.5 rounded-md transition-all ${!isWalkIn ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-500 hover:text-slate-700'}`}>{t('ΥΠΑΡΧΩΝ', 'EXISTING')}</button>
                                            <button onClick={() => setIsWalkIn(true)} className={`text-[9px] font-black px-3 py-1.5 rounded-md transition-all ${isWalkIn ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-500 hover:text-slate-700'}`}>{t('ΕΚΤΑΚΤΟΣ', 'WALK-IN')}</button>
                                        </div>
                                    </div>

                                    {!isWalkIn ? (
                                        <div className="space-y-3">
                                            <div className="relative group">
                                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-300 group-focus-within:text-indigo-500 transition-colors" />
                                                <input
                                                    type="text"
                                                    placeholder={t('Αναζήτηση στη βάση...', 'Search database...')}
                                                    className="w-full pl-10 pr-4 py-2.5 border-none rounded-xl text-sm bg-white shadow-sm focus:ring-2 focus:ring-indigo-100 transition-all font-bold placeholder:text-slate-300"
                                                    value={searchQuery}
                                                    onChange={(e) => setSearchQuery(e.target.value)}
                                                />
                                            </div>
                                            <div className="space-y-2 max-h-[180px] overflow-y-auto pr-2 custom-scrollbar">
                                                <div className="flex items-center justify-between px-1">
                                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-tighter">{t('Αποτελέσματα', 'Matching Records')}</p>
                                                    <span className="text-[9px] font-bold text-slate-300">{clients.length} {t('βρέθηκαν', 'found')}</span>
                                                </div>
                                                {clients.map(lead => (
                                                    <div
                                                        key={lead.id}
                                                        onClick={() => setWizardClient(lead)}
                                                        className={`p-3 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${wizardClient?.id === lead.id ? 'border-indigo-600 bg-white shadow-md' : 'border-transparent bg-white hover:border-slate-100'}`}
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-black ${wizardClient?.id === lead.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                                                {lead.firstName[0]}{lead.lastName[0]}
                                                            </div>
                                                            <div>
                                                                <p className="font-black text-slate-900 text-xs leading-none mb-1">{lead.firstName} {lead.lastName}</p>
                                                                <p className="text-[9px] text-slate-400 font-bold uppercase tracking-tighter">{lead.phone || lead.email || t('Χωρίς στοιχεία επικοινωνίας', 'No contact info')}</p>
                                                            </div>
                                                        </div>
                                                        {wizardClient?.id === lead.id && <CheckCircle2 size={12} className="text-indigo-600" />}
                                                    </div>
                                                ))}
                                                {clients.length === 0 && searchQuery && <p className="text-[10px] text-center text-slate-400 py-4 font-bold uppercase">{t('Δεν βρέθηκαν αποτελέσματα', 'No Matches Found')}</p>}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-3 bg-white p-4 rounded-xl shadow-sm">
                                            <div className="grid grid-cols-2 gap-2">
                                                <input type="text" placeholder={t('Όνομα *', 'First Name *')} value={walkInForm.firstName} onChange={(e) => setWalkInForm({ ...walkInForm, firstName: e.target.value })} className="w-full p-2.5 border border-slate-100 rounded-lg text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-100 outline-none font-bold" />
                                                <input type="text" placeholder={t('Επώνυμο', 'Last Name')} value={walkInForm.lastName} onChange={(e) => setWalkInForm({ ...walkInForm, lastName: e.target.value })} className="w-full p-2.5 border border-slate-100 rounded-lg text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-100 outline-none font-bold" />
                                            </div>
                                            <PhoneInput
                                                value={walkInForm.phone}
                                                onChange={(val) => setWalkInForm({ ...walkInForm, phone: val })}
                                                label={t('Τηλέφωνο *', 'Phone Number *')}
                                                defaultCountry="GR"
                                            />
                                        </div>
                                    )}
                                </div>

                                {/* Section 2: Service Selection */}
                                <div className="flex-1 p-5 space-y-4">
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-[0.15em]">{t('Επιλογή υπηρεσίας', 'Service Logic')}</label>
                                            <div
                                                className="px-3 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-[10px] font-black cursor-pointer flex items-center gap-1.5 transition-all"
                                                onClick={() => setIsClinicDropdownOpen(!isClinicDropdownOpen)}
                                            >
                                                <MapPin size={10} />
                                                <span className="truncate max-w-[100px]">{wizardClinic?.name || t('Αλλαγή κλινικής', 'Switch Clinic')}</span>
                                            </div>
                                        </div>

                                        {isClinicDropdownOpen && (
                                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 space-y-2 animate-in zoom-in-95 duration-200">
                                                <div className="relative">
                                                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                                                    <input
                                                        type="text"
                                                        placeholder={t('Γρήγορη αναζήτηση κλινικής...', 'Quick search clinic...')}
                                                        className="w-full pl-8 pr-3 py-2 bg-white border border-slate-100 rounded-lg text-xs font-bold outline-none ring-offset-0 focus:ring-2 focus:ring-indigo-100"
                                                        value={clinicSearchQuery}
                                                        onChange={(e) => setClinicSearchQuery(e.target.value)}
                                                        autoFocus
                                                    />
                                                </div>
                                                <div className="max-h-[120px] overflow-y-auto custom-scrollbar space-y-1">
                                                    {availableClinics
                                                        .filter(c => c.name.toLowerCase().includes(clinicSearchQuery.toLowerCase()))
                                                        .map(c => (
                                                            <div
                                                                key={c.id}
                                                                className={`px-3 py-2 text-[10px] font-black cursor-pointer transition-all flex items-center justify-between rounded-md ${wizardClinic?.id === c.id ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-600 hover:bg-slate-100'}`}
                                                                onClick={async () => {
                                                                    setWizardClinic(c);
                                                                    setIsClinicDropdownOpen(false);
                                                                    setClinicSearchQuery('');
                                                                    try {
                                                                        const srvRes = await clinicsAPI.getServices(c.id);
                                                                        setAvailableServices(srvRes.data);
                                                                    } catch (err) { console.error(err); }
                                                                }}
                                                            >
                                                                <span>{c.name}</span>
                                                                {wizardClinic?.id === c.id && <CheckCircle2 size={10} />}
                                                            </div>
                                                        ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    <div className="relative group">
                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-300 group-focus-within:text-emerald-500 transition-colors" />
                                        <input
                                            type="text"
                                            placeholder={t('Αναζήτηση θεραπείας...', 'Find treatment...')}
                                            className="w-full pl-10 pr-4 py-2.5 border-none rounded-xl text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-100 transition-all font-bold placeholder:text-slate-300"
                                            value={serviceSearchQuery}
                                            onChange={(e) => setServiceSearchQuery(e.target.value)}
                                        />
                                    </div>

                                    <div className="space-y-3 max-h-[250px] overflow-y-auto pr-2 custom-scrollbar">
                                        {!serviceSearchQuery ? (
                                            <div className="py-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                                                <p className="text-[10px] font-black uppercase text-slate-400">{t('Πληκτρολογήστε για αναζήτηση υπηρεσιών...', 'Type to search services...')}</p>
                                            </div>
                                        ) : (
                                            Object.entries(
                                                (availableServices || [])
                                                    .filter(s => (s.treatment?.name || s.name || '').toLowerCase().includes(serviceSearchQuery.toLowerCase()))
                                                    .reduce((acc: any, srv) => {
                                                        const cat = srv.treatment?.category || 'General';
                                                        if (!acc[cat]) acc[cat] = [];
                                                        acc[cat].push(srv);
                                                        return acc;
                                                    }, {})
                                            ).map(([category, services]: [string, any]) => (
                                                <div key={category} className="space-y-1.5 mb-3">
                                                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.1em] pl-1 mb-1">{category === 'General' ? t('Γενικά', 'General') : category}</p>
                                                    {services.map((srv: any) => {
                                                        const isSelected = wizardServices.find(s => s.id === srv.id);
                                                        return (
                                                            <div
                                                                key={srv.id}
                                                                onClick={() => {
                                                                    const nextServices = isSelected
                                                                        ? wizardServices.filter(x => x.id !== srv.id)
                                                                        : [...wizardServices, srv];
                                                                    setWizardServices(nextServices);
                                                                    const nextSum = nextServices.reduce((a, b) => a + parseFloat(b.price || '0'), 0);
                                                                    setWizardPrice(nextServices.length > 0 ? String(nextSum) : '');
                                                                }}
                                                                className={`px-3 py-2.5 rounded-xl border-2 cursor-pointer transition-all flex justify-between items-center group/item ${isSelected ? 'border-emerald-500 bg-emerald-50 shadow-sm text-emerald-900' : 'border-transparent bg-slate-50 hover:bg-slate-100 text-slate-700'}`}
                                                            >
                                                                <div className="flex flex-col">
                                                                    <p className="font-black text-[11px] leading-none mb-1">{srv.treatment?.name || srv.name}</p>
                                                                    <p className={`text-[9px] font-bold uppercase tracking-tighter ${isSelected ? 'text-emerald-700/80' : 'text-slate-400'}`}>{srv.durationMinutes || srv.duration}{t(' λεπ.', 'M')}</p>
                                                                </div>
                                                                <div className="flex items-center gap-3">
                                                                    <span className="font-black text-xs">€{srv.price}</span>
                                                                    {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ))
                                        )}
                                        {availableServices.length === 0 && <p className="text-[10px] text-center text-slate-400 py-6 uppercase font-black">{t('Επιλέξτε πρώτα κλινική', 'Select Clinic first')}</p>}
                                    </div>
                                </div>
                            </div>
                        )}

                        {wizardStep === 2 && (
                            <div className="p-5 space-y-5 animate-in slide-in-from-bottom-4 duration-300">
                                <div className="space-y-4">
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">{t('Υπεύθυνος επαγγελματίας', 'Assigned Professional')}</label>
                                        <select
                                            className="w-full mt-2 p-3 border-none rounded-xl text-sm bg-slate-50 font-black cursor-pointer ring-offset-0 focus:ring-2 focus:ring-indigo-100 outline-none"
                                            value={wizardProviderId || ''}
                                            onChange={(e) => setWizardProviderId(e.target.value)}
                                        >
                                            <option value="" disabled>{t('Επιλέξτε μέλος προσωπικού...', 'Select Staff Member...')}</option>
                                            <option value={user?.id}>{t('Προσωπικό πρόγραμμα', 'Personal Schedule')} ({user?.firstName})</option>
                                            {isManager && (staff || []).filter(s => s.id !== user?.id).map(s => (
                                                <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>
                                            ))}
                                        </select>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">{t('Ημερομηνία', 'Target Date')}</label>
                                            <div className="relative mt-2">
                                                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-indigo-500" />
                                                <input type="date" value={format(wizardDate, 'yyyy-MM-dd')} onChange={(e) => setWizardDate(parseISO(e.target.value))} className="w-full pl-10 pr-3 py-3 border-none rounded-xl text-sm bg-slate-50 font-black outline-none focus:ring-2 focus:ring-indigo-100" />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">{t('Ώρα', 'Custom Time')}</label>
                                            <div className="relative mt-2">
                                                <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-indigo-500" />
                                                <input type="time" value={wizardTime} onChange={(e) => setWizardTime(e.target.value)} className="w-full pl-10 pr-3 py-3 border-none rounded-xl text-sm bg-slate-50 font-black outline-none focus:ring-2 focus:ring-indigo-100" />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center mb-1">
                                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">{t('Διαθέσιμες ώρες', 'Available Windows')}</label>
                                            {isLoadingSlots && <span className="text-[9px] font-black text-indigo-500 animate-pulse tracking-tighter uppercase">{t('Υπολογισμός...', 'Computing...')}</span>}
                                        </div>
                                        <div className="grid grid-cols-4 gap-2 max-h-[160px] overflow-y-auto pr-2 custom-scrollbar p-1">
                                            {availableTimeSlots.map((slot: any, idx) => (
                                                <div
                                                    key={idx}
                                                    onClick={() => setWizardTime(format(new Date(slot.startTime), 'HH:mm'))}
                                                    className={`py-2 text-center text-[10px] font-black rounded-lg border-2 cursor-pointer transition-all ${wizardTime === format(new Date(slot.startTime), 'HH:mm')
                                                        ? 'border-indigo-600 bg-indigo-600 text-white shadow-md'
                                                        : 'border-transparent hover:border-indigo-100 text-slate-600 bg-slate-50'
                                                        }`}
                                                >
                                                    {format(new Date(slot.startTime), 'HH:mm')}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                                <div className="bg-slate-900 mx-5 p-5 rounded-2xl text-white shadow-2xl relative overflow-hidden group">
                                    <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/10 rounded-full blur-3xl -mr-10 -mt-10" />
                                    <div className="relative z-10 flex flex-col gap-4">
                                        <div className="flex justify-between items-start border-b border-white/5 pb-3">
                                            <div className="flex flex-col">
                                                <span className="text-[9px] font-black text-slate-500 uppercase tracking-[0.2em]">{t('Τρέχουσα κράτηση', 'Active Engagement')}</span>
                                                <p className="text-sm font-black text-white/90">{isWalkIn ? walkInForm.firstName : (wizardClient?.firstName + ' ' + (wizardClient?.lastName || '')) || t('Επισκέπτης', 'Guest Patient')}</p>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[9px] font-black text-slate-500 uppercase tracking-[0.2em]">{t('Τιμή ραντεβού (€)', 'Appointment Price (€)')}</span>
                                                <div className="flex items-center justify-end gap-1 mt-1">
                                                    <span className="text-base font-black text-[#CBFF38]">€</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        step={0.01}
                                                        value={wizardPrice}
                                                        onChange={(e) => setWizardPrice(e.target.value)}
                                                        placeholder={wizardServices.reduce((a, b) => a + parseFloat(b.price || '0'), 0).toFixed(2)}
                                                        className="w-24 px-2 py-1 text-right text-lg font-black text-[#CBFF38] bg-white/10 border border-white/20 rounded-lg focus:outline-none focus:border-[#CBFF38]"
                                                    />
                                                </div>
                                                <span className="text-[9px] text-slate-400">{t('Κατάλογος', 'Catalog')}: €{wizardServices.reduce((a, b) => a + parseFloat(b.price || '0'), 0).toFixed(2)}</span>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div>
                                                <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-0.5">{t('Ανατέθηκε σε', 'Assigned To')}</span>
                                                <p className="text-[11px] font-black text-white/80 uppercase">{staff.find(s => s.id === (wizardProviderId || user?.id))?.firstName || user?.firstName}</p>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-0.5">{t('Αριθμός υπηρεσιών', 'Service Count')}</span>
                                                <p className="text-[11px] font-black text-white/80 uppercase">{wizardServices.length} {t('επιλεγμένες', 'ITEMS SELECTED')}</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="p-5 bg-white border-t border-slate-100 mt-auto shadow-[-20px_0_40px_rgba(0,0,0,0.05)]">
                        <div className="flex gap-3">
                            {wizardStep === 2 && (
                                <Button variant="outline" onClick={() => setWizardStep(1)} className="h-14 w-14 p-0 rounded-2xl border-slate-200 text-slate-400 hover:text-slate-900 transition-all">
                                    <ArrowLeft className="w-5 h-5" />
                                </Button>
                            )}
                            <Button
                                onClick={wizardStep === 1 ? () => setWizardStep(2) : handleCreateBooking}
                                disabled={wizardStep === 1 ? (!wizardClient && !isWalkIn) || wizardServices.length === 0 : !wizardTime}
                                className={`flex-1 h-14 rounded-2xl font-black text-xs uppercase tracking-[0.25em] transition-all active:scale-[0.98] shadow-xl ${wizardStep === 1 ? 'bg-slate-900 text-white hover:bg-black' : 'bg-[#CBFF38] text-slate-900 hover:bg-[#A3D900] shadow-[#CBFF38]/20'}`}
                            >
                                {wizardStep === 1 ? t('Ορισμός προγράμματος', 'Configure Schedule') : t('Δημιουργία ραντεβού', 'Launch Appointment')}
                            </Button>
                        </div>
                    </div>
                </div>
            )}


            {/* Appointment Detail Drawer */}
            {isDetailDrawerOpen && selectedApt && (
                <div className="fixed top-0 right-0 w-[400px] h-screen bg-white border-l border-gray-200 shadow-2xl flex flex-col z-[1000] animate-in slide-in-from-right">
                    <div className="p-6 text-white bg-gradient-to-br from-slate-800 to-indigo-900">
                        <div className="flex justify-between items-start mb-4">
                            <h2 className="text-xl font-black text-white">{selectedApt.client?.firstName} {selectedApt.client?.lastName}</h2>
                            <button onClick={() => setIsDetailDrawerOpen(false)} className="text-white/70 hover:text-white"><X size={20} /></button>
                        </div>
                        <div className="flex items-center gap-2 text-sm font-medium text-white/90">
                            <Clock size={14} /> {format(new Date(selectedApt.startTime), isGreek ? 'EEEE, d MMMM yyyy' : 'EEEE, MMM do, yyyy', dfLocale)}
                        </div>
                        <div className="flex items-center gap-2 text-sm font-medium text-white/90 mt-1">
                            <MapPin size={14} /> {formatClinicTime(selectedApt.startTime, selectedApt.clinic?.timezone)} - {formatClinicTime(selectedApt.endTime, selectedApt.clinic?.timezone)}
                            {!(selectedApt.status === 'COMPLETED' || selectedApt.status === 'EXECUTED') && (
                                <button 
                                    onClick={() => setIsEditingDuration(!isEditingDuration)} 
                                    className="ml-2 px-2 py-0.5 bg-white/20 hover:bg-white/30 rounded text-[10px] uppercase font-bold tracking-widest transition-colors"
                                >
                                    {isEditingDuration ? t('Ακύρωση', 'Cancel') : t('Αλλαγή διάρκειας', 'Edit Duration')}
                                </button>
                            )}
                        </div>

                        {isEditingDuration && (
                            <div className="flex items-center gap-2 mt-2 bg-white/10 p-2 rounded-lg border border-white/20">
                                <span className="text-[10px] font-bold uppercase tracking-widest text-white/70">{t('Διάρκεια (λεπτά):', 'Duration (mins):')}</span>
                                <input 
                                    type="number" 
                                    value={editedDuration} 
                                    onChange={e => setEditedDuration(Number(e.target.value))} 
                                    className="w-16 px-2 py-1 text-black text-xs font-bold rounded outline-none focus:ring-2 focus:ring-indigo-400"
                                    min={1}
                                />
                                <button 
                                    onClick={async () => {
                                        try {
                                            const start = new Date(selectedApt.startTime);
                                            const newEnd = new Date(start.getTime() + editedDuration * 60000);
                                            await bookingAPI.updateAppointment(selectedApt.id, {
                                                endTime: newEnd.toISOString()
                                            });
                                            toast.success(t("Η διάρκεια ενημερώθηκε επιτυχώς!", "Duration updated successfully!"));
                                            dispatch(fetchClinicAppointments(currentFilters));
                                            setIsEditingDuration(false);
                                            setSelectedApt({...selectedApt, endTime: newEnd.toISOString()});
                                        } catch(err) {
                                            toast.error(t("Η ενημέρωση της διάρκειας απέτυχε", "Failed to update duration"));
                                        }
                                    }}
                                    className="px-3 py-1 bg-indigo-500 hover:bg-indigo-600 rounded text-[10px] font-bold uppercase tracking-widest transition-colors ml-auto"
                                >
                                    {t('Αποθήκευση', 'Save')}
                                </button>
                            </div>
                        )}
                        <div className="flex flex-col gap-1 mt-4 pt-4 border-t border-white/10">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-white/60">{t('Επικοινωνία πελάτη', 'Client Contact')}</p>
                            <p className="text-xs font-bold">{selectedApt.client?.phone || t('Χωρίς τηλέφωνο', 'No phone')}</p>
                            <p className="text-xs font-bold opacity-80">{selectedApt.client?.email}</p>
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-2 bg-white/10 p-3 rounded-lg border border-white/5">
                            <div className="flex flex-col">
                                <span className="text-[9px] font-bold text-white/50 uppercase">{t('Κλινική', 'Clinic')}</span>
                                <span className="text-xs font-black truncate">{selectedApt.clinic?.name || t('Κύρια κλινική', 'Main Clinic')}</span>
                            </div>
                            <div className="flex flex-col border-l border-white/10 pl-3">
                                <span className="text-[9px] font-bold text-white/50 uppercase">{t('Υπεύθυνος', 'Provider')}</span>
                                <span className="text-xs font-black truncate">{selectedApt.bookedByInfo?.name || t('Σύστημα', 'System')}</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 space-y-6">
                        <div>
                            <div className="flex justify-between items-center mb-2">
                                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t('Στοιχεία υπηρεσίας', 'Service Details')}</p>
                                {!(selectedApt.status === 'COMPLETED' || selectedApt.status === 'EXECUTED') && (
                                    <button onClick={() => {
                                        if (!isEditingService) {
                                            const mainSrv = selectedApt.service || drawerServices.find(s => s.id === selectedApt.serviceId) || allAvailableServices.find(s => s.id === selectedApt.serviceId);
                                            const initialExtra = selectedApt.additionalServiceIds?.map((id: string) =>
                                                allAvailableServices.find(s => s.id === id) || drawerServices.find(s => s.id === id) || { id, name: t('Φόρτωση...', 'Loading...') }
                                            ) || [];
                                            setEditServices([mainSrv, ...initialExtra].filter(Boolean));
                                        }
                                        setIsEditingService(!isEditingService);
                                    }} className="text-indigo-600 hover:text-indigo-800 text-[10px] font-black uppercase tracking-widest bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-md transition-colors">
                                        {isEditingService ? t('Ακύρωση επεξεργασίας', 'Cancel Edit') : t('Επεξεργασία υπηρεσιών', 'Edit Services')}
                                    </button>
                                )}
                            </div>

                            {isEditingService ? (
                                <div className="bg-white p-4 rounded-xl border-2 border-indigo-200 shadow-sm space-y-4 animate-in fade-in zoom-in-95 duration-200">
                                    <div>
                                        <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-2">{t('Επιλεγμένες υπηρεσίες', 'Selected Services')}</p>
                                        <div className="space-y-2 mb-3">
                                            {editServices.map((srv, idx) => (
                                                <div key={idx} className="flex justify-between items-center bg-gray-50 p-2.5 border border-gray-100 rounded-lg">
                                                    <span className="text-xs font-bold text-gray-700 leading-none">
                                                        {srv.treatment?.name || srv.name}
                                                        <span className="text-[9px] text-gray-400 ml-1">({srv.clinicName || t('Άγνωστο', 'Unknown')})</span>
                                                        {idx === 0 && <span className="ml-2 text-[8px] bg-indigo-100 text-indigo-600 px-1.5 py-0.5 rounded font-black uppercase tracking-widest">{t('Κύρια', 'Primary')}</span>}
                                                    </span>
                                                    <button onClick={() => {
                                                        setEditServices(prev => prev.filter((_, i) => i !== idx));
                                                        const currentTotal = parseFloat(editPrice) || 0;
                                                        const newTotal = Math.max(0, currentTotal - (parseFloat(srv.price) || 0));
                                                        setEditPrice(newTotal.toFixed(2));
                                                    }} className="text-red-400 hover:text-red-600 p-1 bg-white rounded shadow-sm border border-gray-100"><X size={12} /></button>
                                                </div>
                                            ))}
                                            {editServices.length === 0 && (
                                                <p className="text-[10px] text-red-500 font-bold">{t('Απαιτείται τουλάχιστον μία υπηρεσία.', 'You must have at least one service.')}</p>
                                            )}
                                        </div>
                                        <select
                                            className="w-full text-xs p-2.5 border border-gray-200 rounded-lg font-bold text-gray-600 bg-white shadow-sm focus:border-indigo-500 outline-none"
                                            onChange={(e) => {
                                                const srv = allAvailableServices.find(s => s.id === e.target.value) || drawerServices.find(s => s.id === e.target.value);
                                                if (srv) {
                                                    const updatedServices = [...editServices, srv];
                                                    setEditServices(updatedServices);
                                                    setEditPrice(updatedServices.reduce((sum, s) => sum + (parseFloat(s.price) || 0), 0).toFixed(2));
                                                }
                                                e.target.value = "";
                                            }}
                                            defaultValue=""
                                        >
                                            <option value="" disabled>{t('+ Προσθήκη υπηρεσίας από οποιαδήποτε κλινική...', '+ Add Service from any clinic...')}</option>
                                            {allAvailableServices.map(srv => (
                                                <option key={srv.id} value={srv.id}>{srv.treatment?.name || srv.name} - €{srv.price} ({srv.clinicName})</option>
                                            ))}
                                        </select>
                                    </div>

                                    <div className="pt-3 border-t border-gray-100">
                                        <label className="text-[9px] font-bold text-gray-400 uppercase tracking-widest block mb-1.5">{t('Προσαρμογή συνολικής τιμής (€)', 'Total Price Override (€)')}</label>
                                        <input
                                            type="number"
                                            value={editPrice}
                                            onChange={(e) => setEditPrice(e.target.value)}
                                            className="w-full font-black text-lg p-2.5 border border-gray-200 rounded-lg text-gray-900 focus:ring-2 focus:ring-indigo-500 outline-none shadow-sm"
                                        />
                                    </div>

                                    <button
                                        disabled={editServices.length === 0}
                                        onClick={async () => {
                                            if (editServices.length === 0) return;
                                            try {
                                                const amt = parseFloat(editPrice) || 0;
                                                const mainServiceId = editServices[0].id;
                                                const aids = editServices.slice(1).map(s => s.id);

                                                await bookingAPI.updateAppointment(selectedApt.id, {
                                                    serviceId: mainServiceId,
                                                    totalAmount: amt,
                                                    additionalServiceIds: aids
                                                });

                                                setIsEditingService(false);
                                                dispatch(fetchClinicAppointments(currentFilters));
                                                setSelectedApt({
                                                    ...selectedApt,
                                                    serviceId: mainServiceId,
                                                    service: editServices[0],
                                                    totalAmount: amt,
                                                    additionalServiceIds: aids
                                                });
                                            } catch (e) {
                                                console.error(e);
                                                toast.error(t("Η ενημέρωση υπηρεσιών και τιμής απέτυχε.", "Failed to update services & price."));
                                            }
                                        }}
                                        className={`w-full font-black uppercase tracking-widest text-[10px] py-3 rounded-xl transition-all shadow-md mt-2 ${editServices.length === 0 ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700 text-white'}`}
                                    >
                                        {t('Αποθήκευση στοιχείων υπηρεσίας', 'Save Service Details')}
                                    </button>
                                </div>
                            ) : (
                                <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex justify-between items-start gap-4">
                                    <div className="flex-1">
                                        <p className="font-bold text-gray-900 leading-tight">
                                            {selectedApt.serviceName || selectedApt.service?.treatment?.name || selectedApt.service?.name || t('Υπηρεσία', 'Service')}
                                            <span className="text-xs text-gray-500 block font-medium mt-0.5">{selectedApt.service?.durationMinutes || selectedApt.service?.duration || '–'} {t('λεπτά', 'mins')}</span>
                                        </p>

                                        {selectedApt.additionalServiceIds?.length > 0 && (
                                            <div className="mt-2.5 pt-2 border-t border-gray-200/50 space-y-1.5">
                                                {selectedApt.additionalServiceIds.map((id: string) => {
                                                    const srv = drawerServices.find(s => s.id === id) || allAvailableServices.find(s => s.id === id);
                                                    return (
                                                        <div key={id} className="flex justify-between items-center">
                                                            <p className="font-bold text-gray-600 text-[11px] leading-tight flex-1">
                                                                <span className="text-indigo-400 mr-1">+</span> {srv?.treatment?.name || srv?.name || t('Πρόσθετη υπηρεσία', 'Additional Service')}
                                                                <span className="text-gray-400 font-medium ml-1">({srv?.durationMinutes || srv?.duration || '–'}{t('λ', 'm')})</span>
                                                            </p>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-col items-end">
                                        <span className="text-lg font-black text-gray-900 leading-none">€{calculateAptTotal(selectedApt).toFixed(2)}</span>
                                        {selectedApt.additionalServiceIds?.length > 0 && (
                                            <span className="text-[9px] font-black uppercase text-indigo-500 tracking-widest mt-1 bg-indigo-50 px-1.5 py-0.5 rounded">{t('Σύνολο', 'Total')}</span>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Rescheduling & Reassignment (Requirement 12c) */}
                        {selectedApt.status === 'COMPLETED' || selectedApt.status === 'EXECUTED' ? (
                            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-center space-y-1">
                                <div className="flex items-center justify-center gap-1.5 text-amber-800 font-bold text-xs uppercase tracking-wider">
                                    <Lock size={14} /> {t('Ολοκληρωμένο & κλειδωμένο', 'Completed & Locked')}
                                </div>
                                <p className="text-[11px] text-amber-700">
                                    {t('Το ραντεβού έχει ολοκληρωθεί και είναι κλειδωμένο. Η ημερομηνία, η ώρα, το προσωπικό, οι υπηρεσίες και η τιμή δεν μπορούν να τροποποιηθούν.', 'This appointment is complete and locked. Date, time, staff, services, and price cannot be modified.')}
                                </p>
                            </div>
                        ) : (
                        <div className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm space-y-4">
                            <div className="flex items-center gap-2 text-indigo-700">
                                <Calendar size={14} /> <span className="text-[10px] font-black uppercase tracking-widest">{t('Αλλαγή ώρας & ανάθεσης', 'Reschedule & Reassign')}</span>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-gray-400 uppercase leading-none px-1">{t('Ημερομηνία', 'Date')}</label>
                                    <input
                                        type="date"
                                        value={format(new Date(selectedApt.startTime), 'yyyy-MM-dd')}
                                        onChange={(e) => {
                                            const d = new Date(e.target.value);
                                            const old = new Date(selectedApt.startTime);
                                            d.setHours(old.getHours(), old.getMinutes());
                                            setSelectedApt({ ...selectedApt, startTime: d.toISOString() });
                                        }}
                                        className="w-full p-2.5 bg-gray-50 border border-gray-100 rounded-xl text-xs font-black outline-none focus:bg-white focus:ring-1 focus:ring-indigo-100 transition-all"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-gray-400 uppercase leading-none px-1">{t('Ώρα', 'Time')}</label>
                                    <input
                                        type="time"
                                        value={format(new Date(selectedApt.startTime), 'HH:mm')}
                                        onChange={(e) => {
                                            const [h, m] = e.target.value.split(':').map(Number);
                                            const d = new Date(selectedApt.startTime);
                                            d.setHours(h, m);
                                            setSelectedApt({ ...selectedApt, startTime: d.toISOString() });
                                        }}
                                        className="w-full p-2.5 bg-gray-50 border border-gray-100 rounded-xl text-xs font-black outline-none focus:bg-white focus:ring-1 focus:ring-indigo-100 transition-all"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1">
                                <label className="text-[9px] font-black text-gray-400 uppercase leading-none px-1">{t('Υπεύθυνο προσωπικό', 'Staff Assigned')}</label>
                                <select
                                    className="w-full p-2.5 bg-gray-50 border border-gray-100 rounded-xl text-xs font-black outline-none transition-all cursor-pointer"
                                    value={selectedApt.providerId || ''}
                                    onChange={(e) => setSelectedApt({ ...selectedApt, providerId: e.target.value })}
                                >
                                    {!selectedApt.providerId && <option value="">{t('– Χωρίς ανάθεση –', '– Unassigned –')}</option>}
                                    {/* Current provider first if not in staff list */}
                                    {selectedApt.providerName && !staff.find((s: any) => s.id === selectedApt.providerId) && (
                                        <option value={selectedApt.providerId}>{selectedApt.providerName}</option>
                                    )}
                                    {/* All team members */}
                                    <option value={user?.id}>{t('Εγώ', 'Me')} ({user?.firstName} {user?.lastName})</option>
                                    {isManager && (staff || []).filter((s: any) => s.id !== user?.id).map((s: any) => (
                                        <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>
                                    ))}
                                </select>
                            </div>

                            <Button
                                variant="outline"
                                className="w-full py-2.5 bg-indigo-50 border-indigo-100 text-indigo-700 hover:bg-indigo-100 font-black text-[9px] uppercase tracking-widest rounded-xl"
                                onClick={async () => {
                                    try {
                                        await bookingAPI.updateAppointment(selectedApt.id, {
                                            startTime: selectedApt.startTime,
                                            providerId: selectedApt.providerId
                                        });
                                        dispatch(fetchClinicAppointments({ providerId: user?.id }));
                                        toast.success(t("Η αλλαγή ώρας του ραντεβού ολοκληρώθηκε επιτυχώς.", "Appointment rescheduled successfully."));
                                    } catch (err) { toast.error(t("Η αλλαγή ώρας απέτυχε.", "Reschedule failed.")); }
                                }}
                            >
                                {t('Επιβεβαίωση αλλαγών', 'Confirm Updates')}
                            </Button>
                        </div>
                        )}

                        <div>
                            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">{t('Τρέχουσα κατάσταση', 'Current Status')}</p>
                            <select
                                value={selectedApt.status}
                                onChange={(e) => handleStatusUpdate(selectedApt.id, e.target.value)}
                                disabled={selectedApt.status === 'COMPLETED' || selectedApt.status === 'EXECUTED'}
                                className="w-full p-3 bg-white border border-gray-200 rounded-xl text-sm font-bold shadow-sm focus:ring-indigo-500 outline-none"
                            >
                                <option value="PENDING">{t('Κλεισμένο', 'Booked')}</option>
                                <option value="ARRIVED">{t('Μόλις προσήλθε', 'Just Arrived')}</option>
                                <option value="NO_SHOW">{t('Μη προσέλευση', 'No Show')}</option>
                                <option value="CANCELLED">{t('Ακυρωμένο', 'Cancelled')}</option>
                                <option value="COMPLETED">{t('Ολοκληρωμένο', 'Done (Completed)')}</option>
                            </select>
                        </div>

                        {['PENDING', 'ARRIVED'].includes(selectedApt.status) && (
                            <div className="bg-emerald-50 border border-emerald-100 p-4 rounded-xl space-y-4 animate-in fade-in">
                                <div className="flex items-center gap-2 text-emerald-800">
                                    <CreditCard size={18} /> <h3 className="font-black">{t('Είσπραξη πληρωμής', 'Collect Payment')}</h3>
                                </div>

                                <AppointmentBalanceBox
                                    appointmentId={selectedApt.id}
                                    onLoaded={(s) => { if (s.total > 0 || s.paid > 0) setPaymentAmt(s.balance.toFixed(2)); }}
                                />

                                {/* Amount */}
                                <div>
                                    <label className="text-[10px] font-black uppercase text-emerald-600 tracking-widest">{t('Ποσό που εισπράττεται τώρα (€)', 'Amount received now (€)')}</label>
                                    <input
                                        type="number"
                                        value={paymentAmt || calculateAptTotal(selectedApt).toFixed(2)}
                                        onChange={e => setPaymentAmt(e.target.value)}
                                        className="w-full mt-1 p-3 border border-emerald-200 rounded-xl text-emerald-900 font-black focus:bg-white outline-none shadow-inner"
                                    />
                                </div>

                                {/* Two options container */}
                                <div className="grid grid-cols-2 gap-3">
                                    {/* Pay at Venue */}
                                    <button
                                        onClick={handleRecordPayment}
                                        className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-emerald-200 bg-white hover:border-emerald-500 hover:bg-emerald-50 transition-all group"
                                    >
                                        <MapPin size={22} className="text-emerald-500 group-hover:text-emerald-700" />
                                        <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600">{t('Πληρωμή στην κλινική', 'Pay at Venue')}</span>
                                        <span className="text-[8px] font-bold text-gray-400 text-center leading-tight">{t('Επιβεβαίωση, παραμένει σε αναμονή', 'Confirm & stay pending')}</span>
                                    </button>

                                    {/* Card (Manual Mark as Paid) */}
                                    <button
                                        onClick={handleCardCompletePayment}
                                        className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 border-indigo-200 bg-white hover:border-indigo-500 hover:bg-indigo-50 transition-all group"
                                    >
                                        <CreditCard size={22} className="text-indigo-500 group-hover:text-indigo-700" />
                                        <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600">{t('Κάρτα', 'Card')}</span>
                                        <span className="text-[8px] font-bold text-gray-400 text-center leading-tight">{t('Καταχώριση με κάρτα & ολοκλήρωση', 'Record as Card & Complete')}</span>
                                    </button>
                                </div>

                                {/* Complete + collect cash */}
                                <button
                                    onClick={handleCompletePayment}
                                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[10px] uppercase tracking-widest shadow-md transition-all"
                                >
                                    {t('Μετρητά — Είσπραξη & ολοκλήρωση', 'Cash — Collect & Complete')}
                                </button>
                            </div>
                        )}

                        <div className={`pt-4 border-t border-gray-100 flex flex-col gap-2 ${String(user?.role || '').toLowerCase() === 'salesperson' ? 'hidden' : ''}`}>
                            <Button
                                variant="outline"
                                className="w-full h-11 border-red-50 text-red-500 hover:bg-red-50 font-black text-[10px] uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-2"
                                onClick={async () => {
                                    if (await confirmDialog({ message: t("ΕΙΣΤΕ ΒΕΒΑΙΟΙ; Το ραντεβού θα διαγραφεί (soft-delete) και θα ΑΚΥΡΩΘΟΥΝ όλες οι σχετικές εγγραφές εσόδων. Η ενέργεια αυτή καταγράφεται.", "ARE YOU SURE? This will soft-delete the appointment and VOID all related revenue records. This action is audited."), danger: true })) {
                                        try {
                                            await bookingAPI.deleteAppointment(selectedApt.id);
                                            setIsDetailDrawerOpen(false);
                                            setSelectedApt(null);
                                            dispatch(fetchClinicAppointments(currentFilters));
                                        } catch (err) { toast.error(t("Η διαγραφή απέτυχε.", "Delete failed.")); }
                                    }
                                }}
                            >
                                <XCircle className="w-4 h-4" /> {t('Διαγραφή ραντεβού', 'Delete Appointment')}
                            </Button>
                            <p className="text-[9px] text-gray-400 text-center uppercase font-bold px-4">{t('Μόνο απόκρυψη (δεν εμφανίζεται στην προβολή και στα στατιστικά)', 'Soft-Delete Only (Hidden from View & Analytics)')}</p>
                        </div>
                    </div>
                </div>
            )}

            {/* Context Menu (Click Empty Slot) */}
            {contextMenu && contextMenu.visible && (
                <>
                    <div className="fixed inset-0 z-[110]" onClick={() => setContextMenu(null)} />
                    <div
                        className="fixed z-[120] bg-white border border-gray-200 rounded-xl shadow-2xl p-1.5 w-64 animate-in fade-in zoom-in duration-150"
                        style={{ left: contextMenu.x, top: contextMenu.y }}
                    >
                        <div className="p-3 border-b border-gray-50 mb-1 text-center bg-gray-50/50 rounded-t-lg">
                            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{format(contextMenu.date, weekdayDayMonthFmt, dfLocale)}</p>
                            <p className="text-sm font-black text-indigo-700">{contextMenu.time}</p>
                        </div>
                        <button
                            onClick={() => {
                                handleOpenWizard(contextMenu.date, contextMenu.time);
                                setContextMenu(null);
                            }}
                            className="w-full flex items-center gap-3 p-2.5 hover:bg-indigo-50 text-gray-700 hover:text-indigo-700 rounded-lg text-sm font-bold transition-all group"
                        >
                            <div className="p-1.5 bg-indigo-100 text-indigo-600 rounded-md group-hover:bg-indigo-600 group-hover:text-white transition-all"><Plus size={14} /></div>
                            {t('Προσθήκη ραντεβού', 'Add Appointment')}
                        </button>
                        <button
                            onClick={() => {
                                setViewDate(contextMenu.date);
                                setViewMode('day');
                                setContextMenu(null);
                            }}
                            className="w-full flex items-center gap-3 p-2.5 hover:bg-emerald-50 text-gray-700 hover:text-emerald-700 rounded-lg text-sm font-bold transition-all group"
                        >
                            <div className="p-1.5 bg-emerald-100 text-emerald-600 rounded-md group-hover:bg-emerald-600 group-hover:text-white transition-all"><Calendar size={14} /></div>
                            {t('Προβολή ημέρας', 'Go to Day View')}
                        </button>
                        {user?.role === 'clinic_owner' && (
                            <button
                                onClick={async () => {
                                    if (selectedClinicId === 'all') { toast.error(t("Επιλέξτε πρώτα κλινική.", "Please select a clinic first.")); return; }
                                    try {
                                        const startTime = setMinutes(setHours(startOfDay(contextMenu.date), parseInt(contextMenu.time)), 0);
                                        const end = new Date(startTime.getTime() + 60 * 60000);

                                        await bookingAPI.createBlockedSlot({
                                            clinicId: selectedClinicId,
                                            providerId: selectedProviderId === 'all' ? null : selectedProviderId,
                                            startTime: startTime.toISOString(),
                                            endTime: end.toISOString(),
                                            reason: 'Staff Break / Admin Block'
                                        });
                                        setContextMenu(null);
                                        toast.success(t("Ο αποκλεισμός ώρας δημιουργήθηκε επιτυχώς!", "Block time created successfully!"));
                                        dispatch(fetchClinicAppointments({ clinicId: selectedClinicId !== 'all' ? selectedClinicId : undefined }));
                                        dispatch(fetchAvailability({
                                            clinicId: selectedClinicId,
                                            date: format(viewDate, 'yyyy-MM-dd'),
                                            serviceId: 'all'
                                        } as any));
                                    } catch (err) {
                                        console.error(err);
                                        toast.error(t("Ο αποκλεισμός της ώρας απέτυχε.", "Failed to block slot."));
                                    }
                                }}
                                className="w-full flex items-center gap-3 p-2.5 hover:bg-orange-50 text-gray-700 hover:text-orange-700 rounded-lg text-sm font-bold transition-all group"
                            >
                                <div className="p-1.5 bg-orange-100 text-orange-600 rounded-md group-hover:bg-orange-600 group-hover:text-white transition-all"><XCircle size={14} /></div>
                                {t('Αποκλεισμός ώρας', 'Block Time')}
                            </button>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

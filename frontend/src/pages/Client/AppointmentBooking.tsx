import { toast } from "react-hot-toast";
import { localizeAvailabilityReason } from "@/utils/availabilityReason";
import React, { useState, useEffect, useRef } from"react";
import { useDispatch, useSelector } from"react-redux";
import { X } from"lucide-react";
import { useNavigate, useSearchParams } from"react-router-dom";
import { Button } from"@/components/atoms/Button/Button";
import {
 fetchAvailability,
 holdTimeSlot,
 setSelectedClinic,
 addService,
 setSelectedDate,
 setSelectedTimeSlot,
 clearBooking,
} from"@/store/slices/bookingSlice";
import {
 fetchClinicServices,
 fetchClinicById,
} from"@/store/slices/clientSlice";
import { RootState, AppDispatch } from"@/store";
import { bookingAPI } from "@/services/api";
import { getPreferredLanguage } from "@/utils/language";
import type { TimeSlot } from"@/types";
import { css } from"@emotion/css";
import {
 format,
 addMonths,
 subMonths,
 startOfMonth,
 endOfMonth,
 startOfWeek,
 endOfWeek,
 isSameMonth,
 isSameDay,
 addDays,
 isBefore,
 startOfToday
} from"date-fns";
import { el } from "date-fns/locale";
import { FaChevronLeft, FaChevronRight, FaClock, FaCheckCircle, FaCalendarAlt } from "react-icons/fa";

const formatClinicTime = (dateStr: string | Date, timezone?: string) => {
    const d = new Date(dateStr);
    try {
        if (!timezone) throw new Error("No timezone");
        const formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone,
            hour: 'numeric',
            minute: 'numeric',
            hour12: false
        });
        const parts = formatter.formatToParts(d);
        const hour = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
        const minute = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
        const normalizedHour = hour === 24 ? 0 : hour;
        return `${normalizedHour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
    } catch (e) {
        return format(d, "HH:mm");
    }
};

// Nominative month names for the calendar header (date-fns/Intl give the genitive: «Νοεμβρίου»).
const GREEK_MONTHS_NOMINATIVE = [
 "Ιανουάριος","Φεβρουάριος","Μάρτιος","Απρίλιος","Μάιος","Ιούνιος",
 "Ιούλιος","Αύγουστος","Σεπτέμβριος","Οκτώβριος","Νοέμβριος","Δεκέμβριος",
];

const WEEKDAY_KEYS = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];

// True when the clinic's business hours mark this weekday as closed.
// Without business hours nothing is closed (the availability API still decides).
const isClinicClosedOn = (businessHours: any, day: Date): boolean => {
 if (!businessHours || typeof businessHours !== 'object' || Object.keys(businessHours).length === 0) return false;
 const cfg = businessHours[WEEKDAY_KEYS[day.getDay()]];
 return !(cfg && cfg.isOpen !== false && cfg.open && cfg.close);
};

const containerStyle = css`
 max-width: 1100px;
 margin: 0 auto;
 padding: 12px 0.75rem 32px 0.75rem;
 @media (min-width: 640px) {
 padding: 32px 1rem;
 }
`;

const cardStyle = css`
 background: white;
 border-radius: 20px;
 padding: 16px 14px;
 @media (min-width: 640px) {
 border-radius: 32px;
 padding: 32px;
 }
 box-shadow: 0 10px 30px rgba(0,0,0,0.03);
 border: 1px solid rgba(0,0,0,0.04);
`;

const sidebarCardStyle = css`
 background: #121212;
 border-radius: 20px;
 padding: 16px;
 @media (min-width: 640px) {
 border-radius: 32px;
 padding: 32px;
 }
 color: white;
 box-shadow: 0 40px 80px rgba(0,0,0,0.15);
 position: relative;
 overflow: hidden;
`;

const dayStyle = (isCurrentMonth: boolean, isSelected: boolean, isPast: boolean) => css`
 aspect-ratio: 1;
 display: flex;
 align-items: center;
 justify-content: center;
 cursor: ${isPast ? 'not-allowed' : 'pointer'};
 border-radius: 10px;
 @media (min-width: 640px) {
 border-radius: 16px;
 }
 font-weight: ${isSelected ? '900' : '700'};
 font-size: 12px;
 @media (min-width: 640px) {
 font-size: 14px;
 }
 background: ${isSelected ? '#121212' : 'transparent'};
 color: ${isPast ? '#e2e8f0' : isSelected ? '#CBFF38' : isCurrentMonth ? '#1a202c' : '#cbd5e0'};
 transform: ${isSelected ? 'scale(1.05)' : 'scale(1)'};
 transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
 ${isSelected && 'box-shadow: 0 10px 20px rgba(0,0,0,0.1);'}
 &:hover {
 ${!isPast && !isSelected && 'background: #f1f5f9; color: #000; transform: scale(1.05);'}
 }
`;

const slotButton = (isSelected: boolean, isAvailable: boolean) => css`
  padding: 10px 6px;
  @media (min-width: 640px) {
    padding: 16px 10px;
  }
  text-align: center;
  border-radius: 12px;
  @media (min-width: 640px) {
    border-radius: 16px;
  }
  font-weight: 900;
  font-size: 12px;
  @media (min-width: 640px) {
    font-size: 14px;
  }
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  cursor: ${isAvailable ? 'pointer' : 'not-allowed'};
  border: 2px solid ${isSelected ? '#000' : isAvailable ? '#f1f5f9' : '#fee2e2'};
  background: ${isSelected ? '#000' : isAvailable ? 'white' : '#fef2f2'};
  color: ${isSelected ? '#CBFF38' : isAvailable ? '#000' : '#f87171'};
  ${!isAvailable && 'text-decoration: line-through;'}
  &:hover {
  ${isAvailable && !isSelected && 'border-color: #000; color: #000; transform: translateY(-2px); box-shadow: 0 10px 20px rgba(0,0,0,0.05);'}
  }
`;

export const AppointmentBooking: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
 const navigate = useNavigate();
 const [searchParams] = useSearchParams();
 const {
 availableSlots,
 holdId,
 isLoading: bookingLoading,
 selectedServices,
 selectedClinic,
 availabilityReason,
 } = useSelector((state: RootState) => state.booking);

 const services = useSelector((state: RootState) => state.client.services);
 const clinics = useSelector((state: RootState) => state.client.clinics);
 const selectedClinicFromClient = useSelector((state: RootState) => state.client.selectedClinic);
 const clientLoading = useSelector((state: RootState) => state.client.isLoading);

 const clinicId = searchParams.get("clinicId");
 const serviceIds = searchParams.get("serviceIds")?.split(",") || [];

 const [currentMonth, setCurrentMonth] = useState(new Date());
 const [selectedDateState, setSelectedDateState] = useState(new Date());
 const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);
 const [showMobileTimes, setShowMobileTimes] = useState(false);

 const hasProcessedServices = useRef(false);

 // Only a clinic that matches the URL: a previous booking's clinic must never be used.
 const clinic = [selectedClinic, selectedClinicFromClient].find((c) => c?.id === clinicId) || clinics.find((c) => c.id === clinicId);
 // The page is replaced by the loading screen only until the clinic is known; choosing a date
 // afterwards loads its times in place, without hiding the calendar.
 const isLoading = clientLoading || !clinicId || (bookingLoading && !clinic);

 useEffect(() => {
 if (clinicId) {
 // Start from an empty basket: services, clinic and hold of an earlier visit to this
 // page would otherwise be booked together with the ones in the URL.
 dispatch(clearBooking());
 dispatch(fetchClinicById(clinicId));
 dispatch(fetchClinicServices(clinicId));
 hasProcessedServices.current = false;
 }
 }, [dispatch, clinicId]);

 useEffect(() => {
 if (services.length > 0 && serviceIds.length > 0 && clinicId && !hasProcessedServices.current) {
 const servicesToAdd = services.filter((s) => serviceIds.includes(s.id));
 // Still the previous clinic's service list: wait for this clinic's services.
 if (servicesToAdd.length === 0) return;
 servicesToAdd.forEach((service) => dispatch(addService(service)));

 dispatch(fetchAvailability({
 clinicId,
 serviceId: serviceIds,
 date: format(selectedDateState,"yyyy-MM-dd"),
 }));
 hasProcessedServices.current = true;
 }
 }, [dispatch, services, serviceIds, clinicId, selectedDateState]);

 const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);

 // Days of the visible month(s) that have at least one free time, from the same availability
 // check that builds the time list: closed days, blocked days and full days are all false.
 const [monthDays, setMonthDays] = useState<Record<string, boolean>>({});
 // Until the customer picks something herself, the first day with free times is chosen for her.
 const autoPickDone = useRef(false);
 const autoPickTries = useRef(0);
 const summaryRef = useRef<HTMLDivElement>(null);
 const serviceIdsKey = serviceIds.join(",");

 useEffect(() => {
 if (!clinicId || serviceIds.length === 0) return;
 let active = true;
 bookingAPI.getMonthAvailability({
 clinicId,
 serviceId: serviceIds,
 month: format(currentMonth,"yyyy-MM"),
 providerId: selectedProviderId || undefined,
 }).then((res: any) => {
 if (!active) return;
 const days: Record<string, boolean> = res.data?.days || {};
 setMonthDays((prev) => ({ ...prev, ...days }));
 if (autoPickDone.current) return;
 const first: string | null = res.data?.firstAvailable || null;
 if (first) {
 autoPickDone.current = true;
 if (first !== format(selectedDateState,"yyyy-MM-dd")) {
 const [y, m, d] = first.split("-").map(Number);
 const day = new Date(y, m - 1, d);
 setSelectedDateState(day);
 setSelectedSlot(null);
 dispatch(fetchAvailability({ clinicId, serviceId: serviceIds, date: first, providerId: selectedProviderId || undefined }));
 }
 } else if (autoPickTries.current < 3) {
 // Nothing free this month: look at the next one (up to three months ahead).
 autoPickTries.current += 1;
 setCurrentMonth(addMonths(currentMonth, 1));
 } else {
 autoPickDone.current = true;
 }
 }).catch(() => { /* the calendar still works from the clinic's opening days */ });
 return () => { active = false; };
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [clinicId, serviceIdsKey, currentMonth, selectedProviderId]);

 const handleDateClick = (day: Date) => {
 if (isBefore(day, startOfToday())) return;
 // Clinic closed that weekday (business hours): not selectable.
 if (isClinicClosedOn((clinic as any)?.businessHours, day)) return;
 // No free time that day (blocked, holiday, full): not selectable.
 if (monthDays[format(day,"yyyy-MM-dd")] === false) return;
 autoPickDone.current = true;
 setSelectedDateState(day);
 setSelectedSlot(null);
 if (clinicId && serviceIds.length > 0) {
 dispatch(fetchAvailability({
 clinicId,
 serviceId: serviceIds,
 date: format(day,"yyyy-MM-dd"),
 providerId: selectedProviderId || undefined,
 }));
 }
 };

 const handleProviderSelect = (providerId: string | null) => {
 setSelectedProviderId(providerId);
 setSelectedSlot(null);
 setMonthDays({});
 autoPickDone.current = true;
 if (clinicId && serviceIds.length > 0) {
 dispatch(fetchAvailability({
 clinicId,
 serviceId: serviceIds,
 date: format(selectedDateState,"yyyy-MM-dd"),
 providerId: providerId || undefined,
 }));
 }
 };

 const handleSlotClick = async (slot: TimeSlot) => {
 if (!slot.available) return;
 setSelectedSlot(slot);
 if (clinicId && serviceIds.length > 0) {
 try {
 await dispatch(holdTimeSlot({
 clinicId,
 serviceId: serviceIds[0],
 additionalServiceIds: serviceIds.slice(1),
 providerId: slot.providerId || undefined,
 startTime: slot.startTime,
 endTime: slot.endTime,
 })).unwrap();
 // Phones: the times are under the calendar, the summary and the button further down.
 if (window.innerWidth < 1024) {
 setTimeout(() => summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
 }
 } catch (err) {
 console.error('Failed to hold slot:', err);
 // Someone else holds or booked it: do not let the user continue with this slot.
 setSelectedSlot(null);
 toast.error(isGreek ? 'Η ώρα αυτή δεν είναι πλέον διαθέσιμη. Επιλέξτε άλλη ώρα.' : 'This time is no longer available. Please choose another time.');
 }
 }
 };

 const handleProceed = () => {
 if (!selectedSlot || !clinic) return;
 dispatch(setSelectedClinic(clinic));
 dispatch(setSelectedDate(format(selectedDateState,"yyyy-MM-dd")));
 dispatch(setSelectedTimeSlot(selectedSlot));
 navigate('/checkout');
 };

 const isGreek = getPreferredLanguage() === 'el';
 const dateLocale = isGreek ? { locale: el } : undefined;

 const renderCells = () => {
 const monthStart = startOfMonth(currentMonth);
 const monthEnd = endOfMonth(monthStart);
 const startDate = startOfWeek(monthStart, { weekStartsOn: 1 });
 const endDate = endOfWeek(monthEnd, { weekStartsOn: 1 });

 const rows = [];
 let days = [];
 let day = startDate;

 while (day <= endDate) {
 for (let i = 0; i < 7; i++) {
 const cloneDay = day;
 const hasNoFreeTime = monthDays[format(cloneDay,"yyyy-MM-dd")] === false;
 const isClosed = isClinicClosedOn((clinic as any)?.businessHours, cloneDay) || hasNoFreeTime;
 const isPast = isBefore(cloneDay, startOfToday()) || isClosed;
 days.push(
 <div
 key={day.toISOString()}
 className={dayStyle(isSameMonth(day, monthStart), isSameDay(day, selectedDateState) && !isClosed, isPast)}
 onClick={() => handleDateClick(cloneDay)}
 aria-disabled={isPast || undefined}
 title={isClosed && !isBefore(cloneDay, startOfToday()) ? (hasNoFreeTime && !isClinicClosedOn((clinic as any)?.businessHours, cloneDay) ? (isGreek ? "Μη διαθέσιμο" : "Not available") : (isGreek ? "Κλειστά" : "Closed")) : undefined}
 >
 <span>{format(day,"d")}</span>
 </div>
 );
 day = addDays(day, 1);
 }
 rows.push(<div className="grid grid-cols-7 gap-1" key={day.toISOString()}>{days}</div>);
 days = [];
 }
 return <div className="space-y-1">{rows}</div>;
 };

 if (isLoading) return <div className="min-h-screen flex items-center justify-center text-gray-400 font-black uppercase tracking-tighter animate-pulse">{isGreek ? "Φόρτωση διαθεσιμότητας..." : "Establishing Connection..."}</div>;

 return (
 <div className="min-h-screen bg-[#FDFDFD]">
 <div className={containerStyle}>
  <div className="flex items-center justify-between mb-4 sm:mb-8 flex-wrap gap-2 sm:gap-4">
  <button onClick={() => navigate(-1)} className="group flex items-center gap-2 sm:gap-3 text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-black transition-all">
  <div className="size-7 sm:size-8 rounded-xl bg-gray-50 flex items-center justify-center group-hover:bg-[#CBFF38] group-hover:text-black transition-all shadow-sm">
  <FaChevronLeft size={10} />
  </div>
  {isGreek ? "Πίσω στην Αναζήτηση" : "Back to Search"}
  </button>
  
  <div className="flex items-center gap-2 sm:gap-4">
  <div className="flex flex-col items-center">
  <div className="size-7 sm:size-8 rounded-xl bg-[#121212] text-[#CBFF38] flex items-center justify-center font-black text-xs shadow-xl shadow-black/10">1</div>
  <span className="text-[7px] sm:text-[8px] font-black uppercase mt-1 tracking-widest">{isGreek ? "Ώρα" : "Time"}</span>
  </div>
  <div className="w-4 sm:w-12 h-[2px] bg-gray-100 -mt-4" />
  <div className="flex flex-col items-center">
  <div className="size-7 sm:size-8 rounded-xl bg-white border border-gray-100 text-gray-400 flex items-center justify-center font-black text-xs shadow-sm">2</div>
  <span className="text-[7px] sm:text-[8px] font-black uppercase mt-1 tracking-widest">{isGreek ? "Στοιχεία" : "Details"}</span>
  </div>
  </div>
  </div>

  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
  {/* Calendar Section */}
  <div className="lg:col-span-8 space-y-4 sm:space-y-8">
  <div className={cardStyle}>
  <div className="flex items-center justify-between mb-4 sm:mb-6">
  <div>
  <h4 className="text-[8px] sm:text-[9px] font-black tracking-[0.2em] uppercase text-gray-400 mb-0.5 sm:mb-1">{isGreek ? "Επιλέξτε Ημερομηνία & Ώρα" : "Select the Exact Time"}</h4>
  <h2 className="text-base sm:text-xl font-black uppercase text-gray-900">{isGreek ? `${GREEK_MONTHS_NOMINATIVE[currentMonth.getMonth()]} ${currentMonth.getFullYear()}` : format(currentMonth,"MMMM yyyy")}</h2>
  </div>
  <div className="flex gap-1.5 sm:gap-2">
  <button onClick={() => { autoPickDone.current = true; setCurrentMonth(subMonths(currentMonth, 1)); }} className="size-8 sm:size-10 rounded-lg sm:rounded-xl border border-gray-100 flex items-center justify-center hover:bg-[#121212] hover:text-[#CBFF38] hover:border-[#121212] transition-colors"><FaChevronLeft size={10} /></button>
  <button onClick={() => { autoPickDone.current = true; setCurrentMonth(addMonths(currentMonth, 1)); }} className="size-8 sm:size-10 rounded-lg sm:rounded-xl border border-gray-100 flex items-center justify-center hover:bg-[#121212] hover:text-[#CBFF38] hover:border-[#121212] transition-colors"><FaChevronRight size={10} /></button>
  </div>
  </div>
  <div className="grid grid-cols-7 gap-1 mb-4">
 {(isGreek ? ["Δευ","Τρι","Τετ","Πεμ","Παρ","Σαβ","Κυρ"] : ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]).map(d => (
 <div key={d} className="text-center text-[9px] font-bold text-gray-300 uppercase tracking-widest py-1">{d}</div>
 ))}
 </div>
 {renderCells()}
 </div>

 {/* The times of the chosen day, on every screen size: they show as soon as the page opens. */}
 <div className={cardStyle}>
 <div className="flex items-center gap-3 mb-6">
 <div className="size-8 rounded-lg bg-lime-50 flex items-center justify-center">
 <FaClock className="text-lime-500" size={14} />
 </div>
 <h3 className="text-xl font-black uppercase text-gray-900">{isGreek ? 'Διαθέσιμες Ώρες' : 'Available Times'}</h3>
 </div>

 {/* Provider Selection (Step B2) */}
 {clinic?.providers && clinic.providers.length > 0 && (
 <div className="mb-8 p-4 bg-gray-50 rounded-2xl border border-gray-100">
 <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-widest mb-4">{isGreek ? 'Επιλογή Ειδικού (Προαιρετικό)' : 'Choose Professional (Optional)'}</h4>
 <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
 <button
 className={`shrink-0 flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition-all ${!selectedProviderId ? 'border-lime-500 bg-white shadow-sm' : 'border-transparent'}`}
 onClick={() => handleProviderSelect(null)}
 >
 <div className="size-12 rounded-full bg-gray-200 flex items-center justify-center font-black text-xs text-gray-500">{isGreek ? 'Όλοι' : 'Any'}</div>
 <span className="text-[10px] font-black uppercase tracking-tight">{isGreek ? 'Οποιοσδήποτε Ειδικός' : 'Any Professional'}</span>
 </button>
 {clinic.providers.map((p: any) => (
 <button
 key={p.id}
 className={`shrink-0 flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition-all ${selectedProviderId === p.id ? 'border-lime-500 bg-white shadow-sm' : 'border-transparent'}`}
 onClick={() => handleProviderSelect(p.id)}
 >
 <img src={p.photoUrl || `https://ui-avatars.com/api/?name=${p.firstName}+${p.lastName}&background=random`} className="size-12 rounded-full object-cover" alt={p.firstName} />
 <span className="text-[10px] font-black tracking-tight">{p.firstName}</span>
 </button>
 ))}
 </div>
 </div>
 )}

 {availableSlots.length > 0 ? (
 <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
 {availableSlots.map((slot) => (
 <button
 key={slot.startTime}
 className={slotButton(selectedSlot?.startTime === slot.startTime, slot.available)}
 onClick={() => handleSlotClick(slot)}
 >
 {formatClinicTime(slot.startTime, clinic?.timezone)}
 </button>
 ))}
 </div>
 ) : bookingLoading ? (
 <div className="text-center py-12 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
 <p className="text-sm font-black uppercase text-gray-400 animate-pulse">{isGreek ? 'Φόρτωση διαθέσιμων ωρών...' : 'Loading available times...'}</p>
 </div>
 ) : (
 <div className="text-center py-12 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
 <p className="text-sm font-black uppercase text-gray-400">{isGreek ? 'Δεν υπάρχει διαθεσιμότητα αυτή τη μέρα. Δοκιμάστε άλλη ημέρα.' : 'No availability for this date. Try another day.'}</p>
 {localizeAvailabilityReason(availabilityReason, isGreek) && (
 <p className="text-[10px] font-black uppercase text-red-500 mt-2">{localizeAvailabilityReason(availabilityReason, isGreek)}</p>
 )}
 </div>
 )}
 </div>
 </div>

 {/* High Contrast Sidebar Summary */}
 <div ref={summaryRef} className="lg:col-span-4 sticky top-8">
 <div className={sidebarCardStyle}>
 <div className="absolute top-0 right-0 w-32 h-32 bg-[#CBFF38]/5 rounded-full blur-2xl" />
 
 <h3 className="text-xl font-black uppercase text-white mb-6 pb-4 border-b border-white/10 relative z-10">{isGreek ? 'Στοιχεία Κράτησης' : 'Booking Details'}</h3>

 <div className="space-y-6 mb-8 relative z-10">
 <div>
 <h4 className="text-[9px] font-black uppercase text-gray-500 tracking-widest mb-2">{isGreek ? 'Επιλεγμένη Κλινική' : 'Clinic Selected'}</h4>
 <p className="text-base font-black text-white">{clinic?.name}</p>
 </div>

 <div>
 <h4 className="text-[9px] font-black uppercase text-gray-500 tracking-widest mb-2">{isGreek ? 'Θεραπείες Ενδιαφέροντος' : 'Requested Treatments'}</h4>
 <div className="space-y-2">
 {selectedServices.map(s => (
 <div key={s.id} className="flex justify-between items-center bg-white/5 border border-white/10 p-4 rounded-xl">
 <span className="text-[10px] font-black text-white tracking-widest">{s.treatment?.name || s.name || (isGreek ? 'Θεραπεία' : 'Treatment')}</span>
 <span className="text-[12px] font-black text-[#CBFF38]"><span className="font-sans font-medium">€</span>{Number(s.price).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
 </div>
 ))}
 </div>
 </div>

 {selectedSlot && (
 <div className="p-4 rounded-2xl bg-[#CBFF38] text-black shadow-xl shadow-[#CBFF38]/10 animate-in zoom-in-95 duration-300 mt-6">
 <div className="flex items-center gap-2 mb-2">
 <FaCalendarAlt className="text-black/60" size={10} />
 <span className="text-[9px] font-black uppercase text-black/60 tracking-[0.2em]">{isGreek ? 'Προγραμματισμένο για' : 'Scheduled For'}</span>
 </div>
 <p className="text-base font-black uppercase">{format(selectedDateState,"EEEE, dd/MM/yyyy", dateLocale)}</p>
 <p className="text-2xl font-black leading-none">{formatClinicTime(selectedSlot.startTime, clinic?.timezone)}</p>
 </div>
 )}
 </div>

 <div className="border-t border-white/10 pt-6 mb-8 relative z-10">
 <div className="flex justify-between items-center">
 <span className="text-[9px] font-black uppercase text-gray-400 tracking-[0.2em]">{isGreek ? 'Σύνολο' : 'Total'}</span>
 <span className="text-2xl font-black text-white"><span className="font-sans mr-1">€</span>{selectedServices.reduce((acc, s) => acc + Number(s.price), 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
 </div>
 </div>

 <Button
 fullWidth
 disabled={!selectedSlot || !clinic || bookingLoading}
 onClick={handleProceed}
 className="bg-[#CBFF38] text-black hover:bg-lime-400 hover:text-black h-12 rounded-xl font-black uppercase tracking-[0.2em] text-[10px] shadow-lg hover:scale-105 transition-all relative z-10"
 >
 {bookingLoading ? (isGreek ? "Αναμονή..." : "Waiting...") : (isGreek ? "Ολοκλήρωση" : "Checkout")}
 </Button>

 {/* Only once a time is chosen (a hold left from an earlier choice says nothing about now). */}
 {holdId && selectedSlot && (
 <div className="mt-4 flex items-center justify-center gap-2 text-[9px] text-[#CBFF38] font-black uppercase tracking-widest relative z-10 bg-[#CBFF38]/10 py-1.5 rounded-md">
 <FaCheckCircle size={10}/> {isGreek ? 'Η ώρα δεσμεύτηκε για 15 λεπτά' : 'Slot Locked For 15m'}
 </div>
 )}
 </div>
 </div>
 </div>
 </div>

 {/* Mobile Bottom Sheet for Time Slots */}
 {showMobileTimes && (
 <div className="fixed inset-0 z-[1001] bg-black/60 backdrop-blur-sm lg:hidden flex flex-col justify-end transition-opacity">
 <div className="bg-white rounded-t-3xl p-4 sm:p-6 w-full max-h-[75vh] flex flex-col shadow-2xl animate-in slide-in-from-bottom">
 <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4 shrink-0">
 <div>
 <h3 className="text-lg font-black uppercase text-gray-900 leading-tight">{isGreek ? 'Επιλογή Ώρας' : 'Select Time'}</h3>
 <p className="text-[11px] font-bold text-gray-500 mt-0.5">{format(selectedDateState,"EEEE, dd/MM/yyyy", dateLocale)}</p>
 </div>
 <button onClick={() => setShowMobileTimes(false)} className="size-8 rounded-full bg-gray-100 flex items-center justify-center font-bold text-gray-500 hover:bg-gray-200 shrink-0">
 <X className="w-4 h-4" />
 </button>
 </div>

 <div className="flex-1 overflow-y-auto no-scrollbar pb-4 space-y-3">
 {availableSlots.length > 0 ? (
 <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
 {availableSlots.map((slot) => (
 <button
 key={slot.startTime}
 className={slotButton(selectedSlot?.startTime === slot.startTime, slot.available)}
 onClick={() => {
 handleSlotClick(slot);
 if (slot.available) {
 setTimeout(() => setShowMobileTimes(false), 300);
 }
 }}
 >
 {formatClinicTime(slot.startTime, clinic?.timezone)}
 </button>
 ))}
 </div>
 ) : (
 <div className="text-center py-8 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
 <p className="text-xs font-black uppercase text-gray-400">{isGreek ? 'Δεν υπάρχει διαθεσιμότητα αυτή τη μέρα. Δοκιμάστε άλλη ημέρα.' : 'No availability for this date. Try another day.'}</p>
 </div>
 )}
 </div>

 {selectedSlot && (
 <div className="shrink-0 pt-3 border-t border-gray-100">
 <Button
 fullWidth
 disabled={bookingLoading}
 onClick={() => { setShowMobileTimes(false); handleProceed(); }}
 className="bg-[#CBFF38] text-black hover:bg-lime-400 h-12 rounded-xl font-black uppercase tracking-widest text-xs shadow-lg"
 >
 {bookingLoading ? (isGreek ? "Αναμονή..." : "Establishing...") : (isGreek ? "Συνέχεια" : "Continue")}
 </Button>
 </div>
 )}
 </div>
 </div>
 )}

 </div>
 );
};

export default AppointmentBooking;

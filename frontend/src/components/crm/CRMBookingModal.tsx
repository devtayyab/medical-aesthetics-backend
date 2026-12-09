import { toast } from 'react-hot-toast';
import React, { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { X, MapPin, ChevronRight, ChevronLeft, Search, User as UserIcon, Clock } from 'lucide-react';
import { Button } from '@/components/atoms/Button/Button';
import { RootState } from '@/store';
import { format } from 'date-fns';

import { clinicsAPI, bookingAPI, crmAPI } from '@/services/api';
import { useLanguage } from '@/hooks/useLanguage';
import { createClinicUTCDateTime, getClinicLocalTime } from '@/pages/CRM/AppointmentCalendar/useCalendarData';

const formatSlotHm = (value: string | undefined | null, tz: string): string => {
  if (!value) return '';
  if (value.includes('T')) {
    const { hour, minute } = getClinicLocalTime(value, tz);
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  const match = value.match(/(\d{1,2}):(\d{2})/);
  if (!match) return '';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
};

const addMinutesToHm = (startHm: string, minutes: number): string => {
  const [h, m] = startHm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(minutes) || minutes <= 0) return '';
  const total = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const diffHmMinutes = (startHm: string, endHm: string): number => {
  const [sh, sm] = startHm.split(':').map(Number);
  const [eh, em] = endHm.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) return 0;
  return (eh * 60 + em) - (sh * 60 + sm);
};

interface CRMBookingModalProps {
 customerId?: string;
 customerName?: string;
 customerEmail?: string;
 customerPhone?: string;
 customer?: {
 id: string;
 name: string;
 email?: string;
 phone?: string;
 };
 taskId?: string;
 onTaskComplete?: (taskId: string) => void;
 isOpen?: boolean;
 bookedBy?: string;
 clinicId?: string;
 onClose: () => void;
 onSuccess?: () => void;
 initialAppointment?: any;
}

export const CRMBookingModal: React.FC<CRMBookingModalProps> = ({
 customerId,
 customerName,
 customerEmail,
 customerPhone,
 customer,
 taskId,
 onTaskComplete,
 isOpen,
 bookedBy,
 clinicId,
 onClose,
 onSuccess,
 initialAppointment
}) => {
 // Determine initial client state
 const propCustomerId = customer?.id || customerId || (customer as any)?._id || '';
 const propCustomerName = customer?.name || customerName || (customer as any)?.fullName || '';
 const propCustomerEmail = customer?.email || customerEmail || '';
 const propCustomerPhone = customer?.phone || customerPhone || '';

 const { user } = useSelector((state: RootState) => state.auth);
 const { isGreek } = useLanguage();
 const t = (el: string, en: string) => (isGreek ? el : en);
 
 // Internal state for selected client (if selection happens in Step 0)
 const [selectedClient, setSelectedClient] = useState<any>(null);
 const [clientSearch, setClientSearch] = useState('');
 const [clientResults, setClientResults] = useState<any[]>([]);

 // Step state
 const [step, setStep] = useState(() => {
 if (!propCustomerId) return 0; // Search client
 if (clinicId) return 2; // Skip clinic selection
 return 1; // Select clinic
 });



 const [isLoading, setIsLoading] = useState(false);

 // Data
 const [clinics, setClinics] = useState<any[]>([]);
 const [services, setServices] = useState<any[]>([]);
 const [slots, setSlots] = useState<any[]>([]);

 // Selection
 const [selectedClinic, setSelectedClinic] = useState<string>(initialAppointment?.clinicId || clinicId || '');
 // Several treatments per appointment, same shape as the calendar "New Appointment" form:
 // first id is the primary serviceId, the rest go to additionalServiceIds.
 const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>(
 initialAppointment?.serviceId
 ? [initialAppointment.serviceId, ...((initialAppointment.additionalServiceIds || []) as string[]).filter((id: string) => id && id !== initialAppointment.serviceId)]
 : []
 );
 const selectedService = selectedServiceIds[0] || '';
 const selectedServiceKey = selectedServiceIds.join(',');
 const [selectedDate, setSelectedDate] = useState<string>(
 initialAppointment?.startTime 
 ? format(new Date(initialAppointment.startTime), 'yyyy-MM-dd') 
 : format(new Date(), 'yyyy-MM-dd')
 );
 const [selectedSlot, setSelectedSlot] = useState<any>(
 initialAppointment ? {
 startTime: format(new Date(initialAppointment.startTime), 'HH:mm'),
 endTime: format(new Date(initialAppointment.endTime || initialAppointment.startTime), 'HH:mm'),
 } : null
 );
 const [notes, setNotes] = useState(initialAppointment?.notes || '');
 const [disableNotifications, setDisableNotifications] = useState<boolean>(Boolean(initialAppointment?.disableNotifications));
 const [sendInvitation, setSendInvitation] = useState<boolean>(false);
 const [customDurationMinutes, setCustomDurationMinutes] = useState<number | null>(null);
 const [customPrice, setCustomPrice] = useState<string>(
   initialAppointment?.totalAmount != null ? String(initialAppointment.totalAmount) : ''
 );
 const [customStartTime, setCustomStartTime] = useState<string>(
   initialAppointment?.startTime ? formatSlotHm(initialAppointment.startTime, 'Europe/Athens') : ''
 );
 const [customEndTime, setCustomEndTime] = useState<string>(
   initialAppointment?.endTime ? formatSlotHm(initialAppointment.endTime, 'Europe/Athens') : ''
 );
 const submittingRef = React.useRef(false);

 useEffect(() => {
 if (propCustomerId && step === 0) {
 setStep(clinicId ? 2 : 1);
 }
 }, [propCustomerId, step, clinicId]);

 useEffect(() => {
 if (clinicId && !selectedClinic) {
 setSelectedClinic(clinicId);
 }
 }, [clinicId, selectedClinic]);

 useEffect(() => {
 if (initialAppointment && isOpen) {
 setSelectedClinic(initialAppointment.clinicId);
 setSelectedServiceIds(
 initialAppointment.serviceId
 ? [initialAppointment.serviceId, ...((initialAppointment.additionalServiceIds || []) as string[]).filter((id: string) => id && id !== initialAppointment.serviceId)]
 : []
 );
 setSelectedDate(format(new Date(initialAppointment.startTime), 'yyyy-MM-dd'));
 setSelectedSlot({
 startTime: format(new Date(initialAppointment.startTime), 'HH:mm'),
 endTime: format(new Date(initialAppointment.endTime || initialAppointment.startTime), 'HH:mm'),
 // We don't have the full slot object but startTime/endTime are enough for the API
 });
 setNotes(initialAppointment.notes || '');
 setDisableNotifications(Boolean(initialAppointment.disableNotifications));
 setSendInvitation(false);
 const initDur = initialAppointment.startTime && initialAppointment.endTime
   ? Math.round((new Date(initialAppointment.endTime).getTime() - new Date(initialAppointment.startTime).getTime()) / 60000)
   : null;
 setCustomDurationMinutes(initDur && initDur > 0 ? initDur : null);
 setCustomPrice(initialAppointment.totalAmount != null ? String(initialAppointment.totalAmount) : '');
 setCustomStartTime(initialAppointment.startTime ? formatSlotHm(initialAppointment.startTime, 'Europe/Athens') : '');
 setCustomEndTime(initialAppointment.endTime ? formatSlotHm(initialAppointment.endTime, 'Europe/Athens') : '');
 setStep(1); // Start at clinic selection or skip if already selected? 
 // Better to let them navigate.
 }
 }, [initialAppointment, isOpen]);

 // Derived client data
 const finalCustomerId = selectedClient?.id || selectedClient?._id || propCustomerId;
 const finalCustomerName = selectedClient ? `${selectedClient.firstName} ${selectedClient.lastName}` : propCustomerName;
 const finalCustomerEmail = selectedClient?.email || propCustomerEmail;
 const finalCustomerPhone = selectedClient?.phone || propCustomerPhone;

 // Search Clients logic
 useEffect(() => {
 if (!isOpen || step !== 0 || !clientSearch || clientSearch.length < 2) {
 setClientResults([]);
 return;
 }
 
 const searchTimer = setTimeout(async () => {
 setIsLoading(true);
 try {
 const res = await crmAPI.getLeads({ search: clientSearch });
 setClientResults(res.data || []);
 } catch (err) {
 console.error("Search failed", err);
 } finally {
 setIsLoading(false);
 }
 }, 500);

 return () => clearTimeout(searchTimer);
 }, [clientSearch, step, isOpen]);

 // Fetch Clinics on mount
 useEffect(() => {
 if (!isOpen) return;
 const fetchClinics = async () => {
 setIsLoading(true);
 try {
 const res = await clinicsAPI.search({ limit: 100 });
 setClinics(res.data.clinics || []);
 } catch (err) {
 console.error("Failed to fetch clinics", err);
 } finally {
 setIsLoading(false);
 }
 };
 fetchClinics();
 }, [isOpen]);

 // Fetch Services when clinic changes
 useEffect(() => {
 if (!isOpen || !selectedClinic) return;
 const fetchServices = async () => {
 setIsLoading(true);
 try {
 const res = await clinicsAPI.getServices(selectedClinic);
 setServices(res.data || []);
 } catch (err) {
 console.error("Failed to fetch services", err);
 } finally {
 setIsLoading(false);
 }
 };
 fetchServices();
 }, [selectedClinic, isOpen]);

 // Fetch Slots when service/date changes
 useEffect(() => {
 if (!isOpen || !selectedClinic || !selectedService || !selectedDate) return;
 const fetchSlots = async () => {
 setIsLoading(true);
 try {
 const res = await bookingAPI.getAvailability({
 clinicId: selectedClinic,
 // All selected treatments: the availability service sums their durations
 serviceId: selectedServiceIds.length > 1 ? selectedServiceIds : selectedService,
 date: selectedDate
 });
 const slotsData = res.data?.slots || res.data?.data?.slots || res.data?.data || res.data;
 const slotsArray = Array.isArray(slotsData) ? slotsData : [];
 setSlots(slotsArray);
 } catch (err) {
 console.error("Failed to fetch slots", err);
 } finally {
 setIsLoading(false);
 }
 };
 fetchSlots();
 setSelectedSlot(null);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [selectedClinic, selectedServiceKey, selectedDate, isOpen]);

 const selectedServiceObjects = selectedServiceIds
 .map(id => services.find(s => s.id === id))
 .filter(Boolean) as any[];
 // Same duration rule as the calendar form: unknown durations count as 30 min, fallback 60.
 const totalDurationMinutes = (() => {
 const total = selectedServiceObjects.reduce((sum, svc) => {
 const dur = parseInt(String(svc.durationMinutes || svc.duration || 0), 10);
 return sum + (dur > 0 ? dur : 30);
 }, 0);
 return total > 0 ? total : 60;
 })();
 const effectiveDurationMinutes = customDurationMinutes && customDurationMinutes > 0 ? customDurationMinutes : totalDurationMinutes;
 const totalPrice = selectedServiceObjects.reduce((sum, svc) => sum + (Number(svc.price) || 0), 0);
 const additionalServiceIds = selectedServiceIds.slice(1).filter(id => !!id && id !== selectedService);
 const clinicTz = clinics.find(c => c.id === selectedClinic)?.timezone || 'Europe/Athens';
 const customTimeDiff = customStartTime && customEndTime ? diffHmMinutes(customStartTime, customEndTime) : 0;
 const isCustomTimeInvalid = Boolean(customStartTime && customEndTime && customTimeDiff <= 0);
 const hasValidCustomTime = Boolean(customStartTime && customEndTime && customTimeDiff > 0);
 const hasValidTimeSelection = !isCustomTimeInvalid && Boolean(hasValidCustomTime || selectedSlot);

 const toggleService = (id: string) => {
 setCustomDurationMinutes(null);
 setSelectedServiceIds(prev => {
 const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
 const nextSum = next.reduce((sum, sid) => {
 const svc = services.find(s => s.id === sid);
 return sum + (Number(svc?.price) || 0);
 }, 0);
 setCustomPrice(next.length > 0 ? String(nextSum) : '');
 return next;
 });
 };

 if (!isOpen) return null;

 const handleConfirmBooking = async () => {
 if (submittingRef.current) return;
 if (!selectedClinic || !selectedService || !hasValidTimeSelection || !finalCustomerId) {
 return;
 }
 
 const trimmedPrice = customPrice.trim();
 const parsedCustomPrice = trimmedPrice !== '' ? Number(trimmedPrice) : undefined;
 if (parsedCustomPrice !== undefined && (!Number.isFinite(parsedCustomPrice) || parsedCustomPrice < 0)) {
 toast.error(t('Εισαγάγετε έγκυρη τιμή (€0 ή μεγαλύτερη).', 'Please enter a valid price (€0 or higher).'));
 return;
 }

 const bookedByIdUUID = user?.id;
 submittingRef.current = true;
 setIsLoading(true);
 try {
 const localDate = new Date(selectedDate + 'T00:00:00');
 const startDateObj = (() => {
 if (customStartTime) {
 return createClinicUTCDateTime(localDate, customStartTime, clinicTz);
 }
 if (selectedSlot?.startTime?.includes('T')) return new Date(selectedSlot.startTime);
 return createClinicUTCDateTime(localDate, formatSlotHm(selectedSlot?.startTime, clinicTz) || '10:00', clinicTz);
 })();
 const endDateObj = (() => {
 if (hasValidCustomTime && customEndTime) {
 return createClinicUTCDateTime(localDate, customEndTime, clinicTz);
 }
 return new Date(startDateObj.getTime() + effectiveDurationMinutes * 60000);
 })();
 const startISO = startDateObj.toISOString();
 const endISO = endDateObj.toISOString();
 const bookingPayload: any = {
 clientId: finalCustomerId,
 clinicId: selectedClinic,
 serviceId: selectedService,
 additionalServiceIds: additionalServiceIds.length > 0 ? additionalServiceIds : undefined,
 startTime: startISO,
 endTime: endISO,
 notes,
 disableNotifications: Boolean(disableNotifications),
 sendInvitation: Boolean(sendInvitation && !disableNotifications && !/^\s*(απ[όο]|from)\s+fresha\b/i.test(notes || '')),
 status: initialAppointment?.status || 'PENDING',
 providerId: selectedSlot?.providerId || undefined,
 representativeId: user?.role === 'salesperson' ? user.id : undefined,
 ...(parsedCustomPrice !== undefined ? { totalAmount: parsedCustomPrice } : {}),
 clientDetails: {
 fullName: finalCustomerName || 'Unknown',
 email: finalCustomerEmail || '',
 phone: finalCustomerPhone || ''
 }
 };
 
 if (bookedByIdUUID) {
 bookingPayload.bookedById = bookedByIdUUID;
 }

  if (initialAppointment?.id) {
    const isCompleted = ['COMPLETED', 'EXECUTED'].includes(String(initialAppointment.status || '').toUpperCase());
    if (isCompleted && String(user?.role || '').toUpperCase() !== 'SUPER_ADMIN') {
      toast.error(t('Τα ολοκληρωμένα ραντεβού είναι κλειδωμένα και δεν μπορούν να τροποποιηθούν.', 'Completed appointments are locked and cannot be modified.'));
      return;
    }
    // UPDATE branch
    await bookingAPI.updateAppointment(initialAppointment.id, {
 clinicId: selectedClinic,
 serviceId: selectedService,
 additionalServiceIds,
 startTime: bookingPayload.startTime,
 endTime: bookingPayload.endTime,
 notes: bookingPayload.notes,
 disableNotifications: Boolean(disableNotifications),
 ...(parsedCustomPrice !== undefined ? { totalAmount: parsedCustomPrice } : {}),
 });
 } else {
 // CREATE branch
 await bookingAPI.createAppointment(bookingPayload);
 }

 if (taskId && onTaskComplete) {
 await onTaskComplete(taskId);
 }

 if (onSuccess) onSuccess();
 onClose();
 } catch (err: any) {
 console.error("Booking failed", err);
 toast.error(err?.response?.data?.message || t('Η καταχώριση του ραντεβού απέτυχε. Η ώρα ίσως δεν είναι διαθέσιμη ή έγκυρη.', 'Failed to process appointment. Slot might be taken or invalid.'));
 } finally {
 submittingRef.current = false;
 setIsLoading(false);
 }
 };

 const renderStepContent = () => {
 switch (step) {
 case 0:
 return (
 <div className="space-y-4">
 <div className="text-sm font-bold text-slate-500 mb-2">{t('Αναζήτηση & επιλογή πελάτη', 'Search & Select a Client')}</div>
 <div className="relative">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
 <input 
 type="text"
 value={clientSearch}
 onChange={(e) => setClientSearch(e.target.value)}
 placeholder={t('Αναζήτηση με όνομα, email ή τηλέφωνο...', 'Search by name, email or phone...')}
 className="w-full h-11 pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
 />
 </div>
 <div className="space-y-2 mt-4 max-h-[300px] overflow-y-auto">
 {clientResults.map(client => (
 <button
 key={client.id || client._id}
 onClick={() => {
 setSelectedClient(client);
 setStep(clinicId ? 2 : 1);
 }}
 className="w-full p-4 flex items-center gap-4 text-left border border-slate-100 rounded-2xl hover:border-blue-300 hover:bg-blue-50/30 transition-all"
 >
 <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
 <UserIcon className="w-5 h-5" />
 </div>
 <div className="flex-1">
 <div className="text-sm font-black text-slate-800">{client.firstName} {client.lastName}</div>
 <div className="text-[10px] text-slate-500 font-medium">{client.email} | {client.phone || t('Χωρίς τηλέφωνο', 'No phone')}</div>
 </div>
 <ChevronRight className="w-4 h-4 text-slate-300" />
 </button>
 ))}
 {clientSearch.length >= 2 && clientResults.length === 0 && !isLoading && (
 <div className="text-center py-6 text-slate-400 text-xs font-bold">{t('Δεν βρέθηκαν πελάτες για', 'No clients found matching')} "{clientSearch}"</div>
 )}
 </div>
 </div>
 );
 case 1:
 return (
 <div className="space-y-4">
 <div className="flex items-center gap-2 mb-4">
 {!propCustomerId && (
 <Button variant="ghost" size="sm" onClick={() => setStep(0)} className="h-8 w-8 p-0 rounded-full">
 <ChevronLeft className="w-4 h-4" />
 </Button>
 )}
 <div className="text-sm font-bold text-slate-500">{t('Επιλέξτε κλινική', 'Select a Clinic Location')}</div>
 </div>
 <div className="grid grid-cols-1 gap-2">
 {clinics.map(c => (
 <button
 key={c.id}
 onClick={() => { 
 if (selectedClinic !== c.id) {
 setSelectedClinic(c.id); 
 setSelectedServiceIds([]);
 setCustomPrice('');
 setSelectedSlot(null);
 setCustomStartTime('');
 setCustomEndTime('');
 }
 setStep(2); 
 }}
 className={`p-4 text-left border rounded-xl transition-all ${selectedClinic === c.id ? 'border-blue-500 bg-blue-50 shadow-sm' : 'border-slate-100 hover:border-slate-300'}`}
 >
 <div className="flex items-center justify-between">
 <div className="font-black text-slate-800 text-sm uppercase tracking-tight">{c.name}</div>
 <MapPin className="w-4 h-4 text-slate-300" />
 </div>
 <div className="text-[10px] text-slate-500 mt-1 font-medium">{c.address.street}, {c.address.city}</div>
 </button>
 ))}
 </div>
 </div>
 );
 case 2:
 return (
 <div className="space-y-4">
 <div className="flex items-center gap-2 mb-4">
 <Button variant="ghost" size="sm" onClick={() => setStep(clinicId ? 0 : 1)} className="h-8 w-8 p-0 rounded-full">
 <ChevronLeft className="w-4 h-4" />
 </Button>
 <span className="text-sm font-black text-slate-800">{t('Επιλέξτε θεραπείες', 'Choose Treatments')}</span>
 </div>
 <div className="text-[10px] text-slate-500 font-medium -mt-2">{t('Μπορείτε να επιλέξετε περισσότερες από μία θεραπείες για το ίδιο ραντεβού.', 'You can select several treatments for one appointment.')}</div>
 <div className="grid grid-cols-1 gap-2">
 {services.length === 0 ? (
 <div className="text-center py-10 text-slate-400 text-xs font-bold uppercase tracking-widest border border-dashed border-slate-200 rounded-2xl">{t('Δεν βρέθηκαν υπηρεσίες για αυτή την κλινική', 'No services found for this clinic')}</div>
 ) : (
 services.map(s => (
 <button
 key={s.id}
 onClick={() => toggleService(s.id)}
 aria-pressed={selectedServiceIds.includes(s.id)}
 className={`p-4 text-left border rounded-xl transition-all ${selectedServiceIds.includes(s.id) ? 'border-blue-500 bg-blue-50 shadow-sm' : 'border-slate-100 hover:border-slate-300'}`}
 >
 <div className="flex items-center justify-between">
 <div className="font-black text-slate-800 text-sm uppercase tracking-tight">{s.name?.trim() || (s.treatment?.name)}</div>
 <div className="text-blue-600 font-black text-xs">€{s.price}</div>
 </div>
 <div className="text-[10px] text-slate-500 mt-1 font-medium">{t(`Διάρκεια ${s.durationMinutes} λεπτά`, `${s.durationMinutes} minutes duration`)}</div>
 </button>
 ))
 )}
 </div>
 {selectedServiceObjects.length > 0 && (
 <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-[11px] font-bold text-slate-700 flex items-center justify-between">
 <span>{selectedServiceObjects.length} {t('επιλεγμένες', 'selected')} · {totalDurationMinutes} {t('λεπτά', 'min')}</span>
 <span className="text-blue-600 font-black">€{totalPrice}</span>
 </div>
 )}
 </div>
 );
 case 3:
 return (
 <div className="space-y-4">
 <div className="flex items-center gap-2 mb-4">
 <Button variant="ghost" size="sm" onClick={() => setStep(2)} className="h-8 w-8 p-0 rounded-full">
 <ChevronLeft className="w-4 h-4" />
 </Button>
 <span className="text-sm font-black text-slate-800">{t('Επιλέξτε ημερομηνία & ώρα', 'Select Date & Time')}</span>
 </div>
 
 <div className="space-y-4">
 <div>
 <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">{t('Ημερομηνία', 'Available Date')}</label>
 <input 
 type="date" 
 value={selectedDate} 
 onChange={(e) => setSelectedDate(e.target.value)}
 min={initialAppointment ? undefined : format(new Date(), 'yyyy-MM-dd')}
 className="w-full h-10 px-4 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
 />
 </div>

 <div>
 <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">{t('Επιλέξτε ώρα', 'Choose Slot')}</label>
 <div className="grid grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
 {slots.length === 0 ? (
 <div className="col-span-3 py-6 text-center text-slate-400 text-[10px] font-bold uppercase tracking-widest">{t('Δεν υπάρχουν διαθέσιμες προκαθορισμένες ώρες — εισαγάγετε ώρα παρακάτω', 'No predefined slots available — enter custom time below')}</div>
 ) : slots.map((slot, idx) => {
 const isAvailable = slot.available !== false;
 const slotLabel = formatSlotHm(slot.startTime, clinicTz) || slot.startTimeDisplay || slot.startTime;
 const isSelected = selectedSlot === slot || (Boolean(customStartTime) && customStartTime === slotLabel);
 return (
 <button
 key={idx}
 type="button"
 disabled={!isAvailable}
 onClick={() => {
 setSelectedSlot(slot);
 setCustomStartTime(slotLabel);
 setCustomEndTime(addMinutesToHm(slotLabel, effectiveDurationMinutes));
 }}
 className={`p-2.5 text-center text-[11px] font-black border rounded-lg transition-all 
 ${!isAvailable 
 ? 'bg-slate-50 text-slate-400 border-slate-100 cursor-not-allowed opacity-75 relative overflow-hidden' 
 : isSelected 
 ? 'bg-blue-600 text-white border-blue-600 shadow-md scale-105' 
 : 'bg-white text-slate-700 border-slate-100 hover:border-slate-300'
 }`}
 >
 {!isAvailable && (
 <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-50">
 <div className="w-[120%] h-0.5 bg-red-500 -rotate-12 transform origin-center"></div>
 </div>
 )}
 <span className={!isAvailable ? "relative z-10 opacity-60" : ""}>
 {slotLabel}
 </span>
 </button>
 );
 })}
 </div>
 </div>

 <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
 <div className="flex items-center justify-between">
 <label className="text-[10px] font-black uppercase text-slate-600 tracking-widest flex items-center gap-1.5">
 <Clock className="w-3.5 h-3.5 text-blue-600" /> {t('Προσαρμοσμένη ώρα έναρξης & λήξης (Προσωπικό)', 'Custom Start & End Time (Staff)')}
 </label>
 {hasValidCustomTime && (
 <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
 {customTimeDiff} {t('λεπτά', 'min')}
 </span>
 )}
 </div>
 <p className="text-[10px] text-slate-500">
 {t('Επιλέξτε ώρα από τις παραπάνω ή πληκτρολογήστε δική σας ώρα έναρξης και λήξης (π.χ. 17:45 – 18:00).', 'Select a slot above or type any custom start and end time (e.g. 17:45 – 18:00).')}
 </p>
 <div className="grid grid-cols-2 gap-3">
 <div>
 <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest mb-1 block">{t('Ώρα έναρξης', 'Start Time')}</label>
 <input
 type="time"
 value={customStartTime}
 onChange={(e) => {
 const nextStart = e.target.value;
 setCustomStartTime(nextStart);
 setSelectedSlot(null);
 if (nextStart && (!customEndTime || diffHmMinutes(nextStart, customEndTime) <= 0)) {
 setCustomEndTime(addMinutesToHm(nextStart, effectiveDurationMinutes));
 }
 }}
 className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
 />
 </div>
 <div>
 <label className="text-[9px] font-black uppercase text-slate-400 tracking-widest mb-1 block">{t('Ώρα λήξης', 'End Time')}</label>
 <input
 type="time"
 value={customEndTime}
 onChange={(e) => {
 const nextEnd = e.target.value;
 setCustomEndTime(nextEnd);
 if (customStartTime && nextEnd) {
 const diff = diffHmMinutes(customStartTime, nextEnd);
 if (diff > 0 && diff <= 720) {
 setCustomDurationMinutes(diff);
 }
 }
 }}
 className={`w-full h-10 px-3 bg-white border rounded-xl text-xs font-bold text-slate-800 ${
 isCustomTimeInvalid ? 'border-red-400 ring-1 ring-red-400' : 'border-slate-200'
 }`}
 />
 </div>
 </div>
 {isCustomTimeInvalid && (
 <p className="text-[10px] font-bold text-red-600">{t('Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης.', 'End time must be after start time.')}</p>
 )}
 </div>
 </div>
 </div>
 );
 case 4:
 return (
 <div className="space-y-6">
 <div className="flex items-center gap-2 mb-2">
 <Button variant="ghost" size="sm" onClick={() => setStep(3)} className="h-8 w-8 p-0 rounded-full">
 <ChevronLeft className="w-4 h-4" />
 </Button>
 <span className="text-sm font-black text-slate-800">{t('Έλεγχος στοιχείων', 'Verify Final Details')}</span>
 </div>

 <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 space-y-4">
 <div className="flex items-center gap-4">
 <div className="w-10 h-10 rounded-xl bg-white border border-slate-100 flex items-center justify-center text-blue-500 shadow-sm">
 <UserIcon className="w-5 h-5" />
 </div>
 <div className="flex flex-col">
 <span className="text-[9px] font-black uppercase text-slate-400 tracking-widest">{t('Πελάτης', 'Client')}</span>
 <span className="text-sm font-black text-slate-900">{finalCustomerName}</span>
 </div>
 </div>

 <div className="grid grid-cols-2 gap-4">
 <div className="flex flex-col gap-1">
 <span className="text-[9px] font-black uppercase text-slate-400 tracking-widest">{t('Θεραπεία', 'Treatment')}</span>
 <span className="text-[11px] font-black text-slate-800">
 {selectedServiceObjects.length > 0
 ? selectedServiceObjects.map(s => s.name?.trim() || s.treatment?.name || t('Θεραπεία', 'Treatment')).join(' + ')
 : t('Θεραπεία', 'Treatment')}
 </span>
 <span className="text-[10px] font-bold text-slate-500">{totalDurationMinutes} {t('λεπτά', 'min')}</span>
 </div>
 <div className="flex flex-col gap-1">
 <span className="text-[9px] font-black uppercase text-slate-400 tracking-widest">{t('Κλινική', 'Location')}</span>
 <span className="text-[11px] font-black text-slate-800">{clinics.find(c => c.id === selectedClinic)?.name}</span>
 </div>
 <div className="flex flex-col gap-1">
 <span className="text-[9px] font-black uppercase text-slate-400 tracking-widest">{t('Ημερομηνία & ώρα', 'Date & time')}</span>
 <span className="text-[11px] font-black text-slate-800">
 {new Date(selectedDate + 'T00:00:00').toLocaleDateString(isGreek ? 'el-GR' : 'en-GB')} {t('στις', 'at')} {
 customStartTime
 ? `${customStartTime}${customEndTime ? ` – ${customEndTime}` : ''}`
 : (selectedSlot ? formatSlotHm(selectedSlot.startTime, clinicTz) : '')
 }
 </span>
 </div>
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">{t('Διάρκεια (λεπτά)', 'Duration (minutes)')}</label>
 <input
   type="number"
   min={5}
   max={720}
   step={5}
   value={effectiveDurationMinutes}
   onChange={(e) => {
     const v = parseInt(e.target.value, 10);
     const valid = Number.isFinite(v) && v > 0 ? v : null;
     setCustomDurationMinutes(valid);
     if (customStartTime && valid) {
       setCustomEndTime(addMinutesToHm(customStartTime, valid));
     }
   }}
   className="w-full h-10 px-4 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
 />
 </div>

 <div>
 <div className="flex items-center justify-between mb-2">
   <label className="text-[10px] font-black uppercase text-emerald-700 tracking-widest block">{t('Τιμή ραντεβού (€)', 'Appointment Price (€)')}</label>
   {customPrice.trim() !== '' && Math.abs(Number(customPrice) - totalPrice) > 0.005 && (
     <button
       type="button"
       onClick={() => setCustomPrice(String(totalPrice))}
       className="text-[10px] font-bold text-blue-600 hover:text-blue-800 underline"
     >
       {t('Επαναφορά', 'Reset')} (€{totalPrice.toFixed(2)})
     </button>
   )}
 </div>
 <div className="relative">
   <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-emerald-700">€</span>
   <input
     type="number"
     min={0}
     step={0.01}
     value={customPrice}
     onChange={(e) => setCustomPrice(e.target.value)}
     placeholder={totalPrice.toFixed(2)}
     className="w-full h-10 pl-8 pr-4 bg-emerald-50/50 border border-emerald-300 rounded-xl text-xs font-black text-slate-900"
   />
 </div>
 <p className="text-[10px] text-slate-400 mt-1">{t('Τιμή καταλόγου', 'Catalog')}: €{totalPrice.toFixed(2)}</p>
 </div>
 </div>

 <div>
 <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">{t('Σημειώσεις', 'Notes')}</label>
 <textarea 
 value={notes} 
 onChange={(e) => setNotes(e.target.value)}
 placeholder={t('Προσθέστε ειδικές απαιτήσεις ή οδηγίες προετοιμασίας...', 'Add specific requirements or prep instructions...')}
 className="w-full h-24 p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium focus:bg-white transition-all shadow-inner"
 />
 </div>

 <div className="space-y-2">
 <label className="flex items-center gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer select-none">
   <input
     type="checkbox"
     checked={disableNotifications || /^\s*(απ[όο]|from)\s+fresha\b/i.test(notes || '')}
     disabled={/^\s*(απ[όο]|from)\s+fresha\b/i.test(notes || '')}
     onChange={(e) => {
       setDisableNotifications(e.target.checked);
       if (e.target.checked) setSendInvitation(false);
     }}
     className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
   />
   <span className="text-xs font-bold text-slate-700">{t('Απενεργοποίηση αυτόματων ειδοποιήσεων (Email & Push)', 'Disable automatic notifications (Email & Push)')}</span>
 </label>
 {!initialAppointment?.id && (
   <label className={`flex items-center gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl select-none ${(disableNotifications || /^\s*(απ[όο]|from)\s+fresha\b/i.test(notes || '')) ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
     <input
       type="checkbox"
       checked={!disableNotifications && !/^\s*(απ[όο]|from)\s+fresha\b/i.test(notes || '') && sendInvitation}
       disabled={disableNotifications || /^\s*(απ[όο]|from)\s+fresha\b/i.test(notes || '')}
       onChange={(e) => setSendInvitation(e.target.checked)}
       className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
     />
     <span className="text-xs font-bold text-slate-700">{t('Αποστολή πρόσκλησης στον πελάτη (email ορισμού κωδικού)', 'Send Invitation to Customer (Set your password email)')}</span>
   </label>
 )}
 </div>
 </div>
 );
 default:
 return null;
 }
 };

 return (
 <div className="fixed inset-0 z-[99999] flex items-center justify-center pointer-events-none p-4 md:p-6">
 <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm pointer-events-auto" onClick={onClose} />
 <div className="bg-white w-full max-w-xl rounded-[2.5rem] shadow-2xl relative z-10 pointer-events-auto overflow-hidden border border-slate-100 flex flex-col h-full max-h-[85vh]">
 <div className="p-8 border-b border-slate-50 flex items-center justify-between">
 <div>
 <h2 className="text-xl font-black text-slate-800 tracking-tight">{t('Προγραμματισμός Ραντεβού', 'Appointment Scheduling')}</h2>
 </div>
 <button
    type="button"
    onClick={onClose}
    className="w-10 h-10 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-all flex items-center justify-center cursor-pointer border border-slate-200 shadow-sm shrink-0"
    title={t('Κλείσιμο', 'Close')}
    aria-label={t('Κλείσιμο παραθύρου', 'Close modal')}
  >
    <X className="w-5 h-5 stroke-[2.5]" />
  </button>
 </div>

 <div className="flex-1 overflow-y-auto p-8 pt-4">
 {/* Stepper Wizard */}
 <div className="flex items-center justify-between mb-8 px-2">
 {[0, 1, 2, 3, 4].map(s => {
 // Only show step 0 if we started from 0
 if (s === 0 && propCustomerId) return null;
 // Hide step 1 if clinic is already selected
 if (s === 1 && clinicId) return null;
 return (
 <div key={s} className="flex items-center gap-2">
 <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-black transition-all ${step >= s ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' : 'bg-slate-100 text-slate-400'}`}>
 {s}
 </div>
 {s < 4 && <div className={`w-8 h-0.5 rounded-full ${step > s ? 'bg-blue-200' : 'bg-slate-100'}`} />}
 </div>
 );
 })}
 </div>

 <div className="min-h-[300px]">
 {renderStepContent()}
 </div>
 </div>

 <div className="p-8 border-t border-slate-50 bg-slate-50/50 flex items-center justify-end">
 <div className="flex items-center gap-3">
 {(step > 0 && !(step === 1 && propCustomerId) && !(step === 2 && clinicId && propCustomerId)) && (
 <Button 
 variant="ghost"
 onClick={() => {
 if (step === 2 && clinicId) setStep(0);
 else setStep(step - 1);
 }} 
 className="h-12 px-6 text-slate-400 hover:text-slate-800 font-black text-xs uppercase tracking-widest rounded-2xl transition-all active:scale-95"
 >
 <ChevronLeft className="w-4 h-4 mr-2" /> {t('Προηγούμενο', 'Previous')}
 </Button>
 )}
 {step < 4 ? (
 <Button 
 disabled={
 step === 0 && !selectedClient ||
 step === 1 && !selectedClinic || 
 step === 2 && !selectedService || 
 step === 3 && !hasValidTimeSelection ||
 isLoading
 }
 onClick={() => setStep(step + 1)} 
 className="h-12 px-8 bg-slate-900 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-xl hover:bg-slate-800 transition-all active:scale-95"
 >
 {isLoading ? t('Φόρτωση...', 'Loading...') : t('Επόμενο βήμα', 'Next Step')} <ChevronRight className="w-4 h-4 ml-2" />
 </Button>
 ) : (
 <Button 
 onClick={handleConfirmBooking} 
 disabled={isLoading}
 className="h-12 px-10 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-xl shadow-blue-500/20 transition-all active:scale-95"
 >
 {isLoading ? t('Επεξεργασία...', 'Processing...') : t('Ολοκλήρωση κράτησης', 'Complete Booking')}
 </Button>
 )}
 </div>
 </div>
 </div>
 </div>
 );
};

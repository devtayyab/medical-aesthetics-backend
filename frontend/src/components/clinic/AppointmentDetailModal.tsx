
import React, { useState } from 'react';
import { bookingAPI } from '../../services/api';
import { Appointment, AppointmentStatus } from '../../types/clinic.types';
import { X, User, Calendar, Clock, Euro, FileText, Shield, Info, ExternalLink, CheckCircle } from 'lucide-react';
import { formatWeekdayDate, formatTime as formatAthensTime, formatDateTime } from "@/utils/formatters";
import { useLanguage } from "@/hooks/useLanguage";

// Greek display labels only: the status / payment-method codes themselves are never changed.
const STATUS_LABELS_EL: Record<string, string> = {
 PENDING: 'Σε αναμονή',
 PENDING_PAYMENT: 'Σε αναμονή πληρωμής',
 CONFIRMED: 'Επιβεβαιωμένο',
 ARRIVED: 'Προσήλθε',
 IN_PROGRESS: 'Σε εξέλιξη',
 COMPLETED: 'Ολοκληρωμένο',
 EXECUTED: 'Εκτελεσμένο',
 CANCELLED: 'Ακυρωμένο',
 NO_SHOW: 'Μη προσέλευση',
};
const PAYMENT_METHOD_LABELS_EL: Record<string, string> = {
 cash: 'Μετρητά',
 pos: 'POS',
 card: 'Κάρτα',
 bank_transfer: 'Τραπεζική μεταφορά',
 viva_wallet: 'Viva Wallet',
 online_deposit: 'Online προκαταβολή',
 gift_card: 'Δωροκάρτα',
};

interface AppointmentDetailModalProps {
 appointment: Appointment;
 onClose: () => void;
 /** Called after the price was changed, so the list behind can reload. */
 onUpdated?: () => void;
}

const AppointmentDetailModal: React.FC<AppointmentDetailModalProps> = ({ appointment, onClose, onUpdated }) => {
 const isPlatform = appointment.appointmentSource === 'platform_broker';
 const { isGreek } = useLanguage();
 const t = (el: string, en: string) => (isGreek ? el : en);
 
 // Athens time, dd/mm/yyyy, 24h
 const formatDate = (dateStr: string) => formatWeekdayDate(dateStr);
 const formatTime = (dateStr: string) => formatAthensTime(dateStr);

 // The clinic can correct the agreed price of an appointment that is not completed or cancelled.
 const [savedPrice, setSavedPrice] = useState<number | null>(null);
 const [isEditingPrice, setIsEditingPrice] = useState(false);
 const [priceInput, setPriceInput] = useState('');
 const [isSavingPrice, setIsSavingPrice] = useState(false);
 const [priceError, setPriceError] = useState<string | null>(null);
 const shownPrice = savedPrice ?? Number(appointment.totalAmount ?? appointment.service?.price ?? 0);
 const effectiveTotal = savedPrice ?? appointment.totalAmount;
 const canEditPrice = !['COMPLETED', 'EXECUTED', 'CANCELLED', 'NO_SHOW', 'DELETED'].includes(String(appointment.status).toUpperCase());

 const savePrice = async () => {
 const price = priceInput.trim() === '' ? NaN : Number(priceInput);
 if (!Number.isFinite(price) || price < 0) {
 setPriceError(t('Παρακαλούμε εισάγετε έγκυρη τιμή (€0 ή μεγαλύτερη).', 'Please enter a valid price (€0 or higher).'));
 return;
 }
 setIsSavingPrice(true);
 setPriceError(null);
 try {
 await bookingAPI.updateAppointment(appointment.id, { totalAmount: price });
 setSavedPrice(price);
 setIsEditingPrice(false);
 onUpdated?.();
 } catch (err: any) {
 const msg = err?.response?.data?.message;
 setPriceError((Array.isArray(msg) ? msg.join(', ') : msg) || t('Η αλλαγή τιμής απέτυχε.', 'Could not change the price.'));
 } finally {
 setIsSavingPrice(false);
 }
 };

 return (
 <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[9999] p-4 animate-in fade-in duration-300">
 <div className="bg-white rounded-[40px] shadow-2xl max-w-2xl w-full overflow-hidden border border-gray-100 flex flex-col max-h-[90vh]">
 
 {/* Visual Header */}
 <div className="h-32 bg-black relative overflow-hidden shrink-0">
 <div className="absolute top-[-50%] right-[-10%] size-64 bg-[#CBFF38]/20 blur-[80px] rounded-full" />
 <div className="absolute bottom-[-20%] left-[5%] size-32 bg-[#CBFF38]/10 blur-[40px] rounded-full" />
 
 <div className="absolute inset-0 p-8 flex items-end justify-between">
 <div className="space-y-1">
 <div className="flex items-center gap-2">
 <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest ${
 isPlatform ? 'bg-[#CBFF38] text-black' : 'bg-white/10 text-white border border-white/20'
 }`}>
 {isPlatform ? t('Κράτηση BeautyDoctors', 'BeautyDoctors Booking') : t('Απευθείας κράτηση', 'Direct Booking')}
 </span>
 <span className="text-[10px] font-black text-white/40 uppercase tracking-widest">
 ID: {appointment.id}
 </span>
 </div>
 <h2 className="text-2xl font-black text-white uppercase tracking-tighter">
 {t('Επισκόπηση ραντεβού', 'Appointment Overview')}
 </h2>
 </div>
 <button 
 onClick={onClose}
 className="p-3 bg-white/10 hover:bg-white/20 text-white rounded-2xl transition-all border border-white/10 backdrop-blur-md"
 >
 <X size={20} />
 </button>
 </div>
 </div>

 <div className="flex-1 overflow-y-auto p-8 space-y-10 custom-scrollbar">
 {/* Status Banner */}
 <div className="flex items-center justify-between p-6 bg-gray-50 rounded-[32px] border border-gray-100">
 <div className="flex items-center gap-4">
 <div className="size-12 bg-black rounded-2xl flex items-center justify-center text-[#CBFF38]">
 <Info size={24} />
 </div>
 <div>
 <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{t('Τρέχουσα κατάσταση', 'Current Status')}</p>
 <p className="text-lg font-black text-black uppercase tracking-tighter">
 {isGreek ? (STATUS_LABELS_EL[String(appointment.status).toUpperCase()] || appointment.status.replace('_', ' ')) : appointment.status.replace('_', ' ')}
 </p>
 </div>
 </div>
 <div className="text-right">
 <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{t('Κόστος υπηρεσίας', 'Service Fee')}</p>
 {isEditingPrice ? (
 <div className="flex items-center gap-2 justify-end mt-1">
 <input
 type="number"
 min={0}
 step={0.01}
 autoFocus
 value={priceInput}
 onChange={(e) => setPriceInput(e.target.value)}
 className="w-28 px-3 py-1.5 border-2 border-black rounded-xl text-lg font-black text-black text-right outline-none"
 />
 <button
 type="button"
 disabled={isSavingPrice}
 onClick={savePrice}
 className="px-3 py-2 bg-black text-[#CBFF38] rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
 >
 {isSavingPrice ? '...' : t('Αποθήκευση', 'Save')}
 </button>
 <button
 type="button"
 onClick={() => { setIsEditingPrice(false); setPriceError(null); }}
 className="px-2 py-2 text-[10px] font-black uppercase tracking-widest text-gray-500"
 >
 {t('Άκυρο', 'Cancel')}
 </button>
 </div>
 ) : (
 <div className="flex items-center gap-2 justify-end">
 <p className="text-2xl font-black text-[#CBFF38] bg-black px-3 py-1 rounded-xl">
 €{shownPrice.toFixed(2)}
 </p>
 {canEditPrice && (
 <button
 type="button"
 onClick={() => { setPriceInput(String(shownPrice)); setPriceError(null); setIsEditingPrice(true); }}
 className="text-[10px] font-black uppercase tracking-widest text-gray-600 underline hover:text-black"
 >
 {t('Αλλαγή τιμής', 'Change price')}
 </button>
 )}
 </div>
 )}
 {priceError && <p className="text-[11px] font-bold text-red-600 mt-1 max-w-[260px] ml-auto">{priceError}</p>}
 </div>
 </div>

 {/* Grid Details */}
 <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
 
 {/* Client Info */}
 <div className="space-y-4">
 <div className="flex items-center gap-2">
 <User size={14} className="text-[#CBFF38]" />
 <h3 className="text-[10px] font-black text-black uppercase tracking-[0.2em]">{t('Στοιχεία πελάτη', 'Client Details')}</h3>
 </div>
 <div className="p-6 bg-white border border-gray-100 rounded-[32px] shadow-sm space-y-4">
 <div className="flex items-center gap-4">
 <div className="size-10 bg-gray-100 rounded-full flex items-center justify-center font-bold text-gray-500">
 {appointment.client?.firstName?.charAt(0)}{appointment.client?.lastName?.charAt(0)}
 </div>
 <div>
 <p className="font-black text-gray-900 uppercase tracking-tighter">
 {appointment.client?.firstName} {appointment.client?.lastName}
 </p>
 <p className="text-xs text-gray-400 font-medium">{appointment.client?.email}</p>
 </div>
 </div>
 <div className="pt-4 border-t border-gray-50 space-y-2">
 <div className="flex justify-between text-xs">
 <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Τηλέφωνο', 'Phone')}</span>
 <span className="text-gray-900 font-black">{appointment.client?.phone || t('Μ/Δ', 'N/A')}</span>
 </div>
 <div className="flex justify-between text-xs">
 <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Πηγή', 'Source')}</span>
 <span className="text-gray-900 font-black uppercase">{appointment.appointmentSource}</span>
 </div>
 </div>
 </div>
 </div>

 {/* Schedule Info */}
 <div className="space-y-4">
 <div className="flex items-center gap-2">
 <Calendar size={14} className="text-[#CBFF38]" />
 <h3 className="text-[10px] font-black text-black uppercase tracking-[0.2em]">{t('Στοιχεία προγραμματισμού', 'Schedule Details')}</h3>
 </div>
 <div className="p-6 bg-white border border-gray-100 rounded-[32px] shadow-sm space-y-4">
 <div className="flex items-center gap-4">
 <div className="size-10 bg-black rounded-2xl flex items-center justify-center text-[#CBFF38]">
 <Clock size={18} />
 </div>
 <div>
 <p className="font-black text-gray-900 uppercase tracking-tighter">
 {formatTime(appointment.startTime)} - {formatTime(appointment.endTime)}
 </p>
 <p className="text-xs text-gray-400 font-medium">{formatDate(appointment.startTime)}</p>
 </div>
 </div>
 <div className="pt-4 border-t border-gray-50 space-y-2">
  <div className="flex justify-between text-xs">
  <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Κράτηση από', 'Booked By')}</span>
  <span className="text-gray-900 font-black uppercase">
  {((appointment as any).bookedByInfo?.name) || t('Απευθείας online κράτηση', 'Direct Online Booking')}
  </span>
  </div>
  <div className="flex justify-between text-xs">
    <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Γιατρός / Ειδικός', 'Doctor / Specialist')}</span>
    <span className={`font-black uppercase ${(appointment as any).providerName ? 'text-indigo-600' : 'text-gray-400 italic'}`}>
      {/* Server-resolved doctor (QA #34): never the owner/secretary/salesperson who booked */}
      {(appointment as any).providerName ? `${t('Δρ.', 'Dr.')} ${(appointment as any).providerName}` : t('Δεν έχει οριστεί', 'Not assigned')}
    </span>
  </div>
  {(((appointment as any).executedByName || (appointment as any).executedByInfo?.name || (appointment as any).appointmentCompletionReport?.recordedByName) && (
    <div className="flex justify-between text-xs">
      <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Εκτελέστηκε από', 'Executed By')}</span>
      <span className="text-emerald-600 font-black uppercase">
        {(appointment as any).executedByName || (appointment as any).executedByInfo?.name || (appointment as any).appointmentCompletionReport?.recordedByName}
      </span>
    </div>
  ))}
  <div className="flex justify-between text-xs">
  <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Διάρκεια', 'Duration')}</span>
  <span className="text-gray-900 font-black">
    {Math.round((new Date(appointment.endTime).getTime() - new Date(appointment.startTime).getTime()) / 60000)} {t('λεπτά', 'mins')}
  </span>
  </div>
 </div>
 </div>
 </div>

 </div>

 {/* Service Section */}
 <div className="space-y-4">
 <div className="flex items-center gap-2">
 <Shield size={14} className="text-[#CBFF38]" />
 <h3 className="text-[10px] font-black text-black uppercase tracking-[0.2em]">{t('Θεραπείες που πραγματοποιήθηκαν', 'Treatments Performed')}</h3>
 </div>
 
 <div className="space-y-3">
 {/* Primary Service */}
 <div className="p-6 bg-black text-white rounded-[32px] flex items-center justify-between group">
 <div className="flex items-center gap-4">
 <div className="size-14 bg-white/10 rounded-2xl flex items-center justify-center text-[#CBFF38] border border-white/10">
 <FileText size={28} />
 </div>
 <div>
 <h4 className="text-xl font-black uppercase tracking-tighter leading-none">
 {appointment.serviceName || appointment.service?.treatment?.name}
 </h4>
 <p className="text-xs text-gray-400 font-medium mt-1">{t('Κύρια θεραπεία', 'Primary Therapy Record')}</p>
 </div>
 </div>
 <div className="text-right">
 <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1">{t('Τιμή', 'Price')}</p>
 <div className="flex items-center gap-2 text-[#CBFF38]">
 <Euro size={20} />
 <span className="text-3xl font-black tracking-tighter">
 {(!appointment.additionalServiceIds?.length && effectiveTotal != null)
   ? Number(effectiveTotal).toFixed(2)
   : Number(appointment.service?.price ?? effectiveTotal ?? 0).toFixed(2)}
 </span>
 </div>
 </div>
 </div>

  {/* Additional Services (Mapped from treatmentDetails or direct column) */}
  {(((appointment as any).additionalServices && (appointment as any).additionalServices.length > 0) || (appointment.additionalServiceIds && appointment.additionalServiceIds.length > 0)) && (
  <div className="grid grid-cols-1 gap-2">
  <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest px-4">{t('Πρόσθετες θεραπείες', 'Additional Procedures')}</p>
  
  {((appointment as any).additionalServices && (appointment as any).additionalServices.length > 0) ? (
    (appointment as any).additionalServices.map((svc: any, idx: number) => (
      <div key={idx} className="p-4 bg-gray-50 border border-gray-100 rounded-2xl flex justify-between items-center">
        <div className="flex items-center gap-3">
          <CheckCircle className="size-4 text-[#CBFF38]" />
          <span className="text-xs font-black uppercase tracking-tighter text-gray-900">
            {svc.name}
          </span>
        </div>
        {svc.price !== undefined && (
          <span className="text-[12px] font-black text-gray-400">€{Number(svc.price).toFixed(2)}</span>
        )}
      </div>
    ))
  ) : (
    appointment.additionalServiceIds.map((serviceId: string, idx: number) => (
    <div key={idx} className="p-4 bg-gray-50 border border-gray-100 rounded-2xl flex justify-between items-center">
    <div className="flex items-center gap-3">
    <CheckCircle className="size-4 text-[#CBFF38]" />
    <span className="text-xs font-black uppercase tracking-tighter text-gray-900">
    {/* Show name from treatmentDetails if available, otherwise fallback to ID */}
    {appointment.treatmentDetails?.actualServiceNames?.[idx + 1] || t(`Πρόσθετη θεραπεία #${idx + 1}`, `Additional Treatment #${idx + 1}`)}
    </span>
    </div>
    <span className="text-[10px] font-black text-gray-400">ID: {serviceId.slice(0, 8)}</span>
    </div>
    ))
  )}
  </div>
  )}
 </div>
 </div>

  {/* Payment & Settlement Info */}
  {(appointment.paymentMethod || appointment.amountPaid != null || appointment.appointmentCompletionReport?.amountPaid != null || appointment.totalAmount != null) && (() => {
    const primaryPrice = Number(appointment.service?.price || 0);
    const additionalPrice = ((appointment as any).additionalServices || []).reduce((sum: number, s: any) => sum + Number(s.price || 0), 0);
    const baseAmount = primaryPrice + additionalPrice;
    const isVenue = String(appointment.paymentMethod || '').toLowerCase() === 'venue';
    const statusUpper = String(appointment.status || '').toUpperCase();
    const isCompleted = statusUpper === 'COMPLETED' || statusUpper === 'EXECUTED' || !!appointment.executedAt || !!(appointment as any).serviceExecuted;
    const expectedTotal = Number(effectiveTotal != null ? effectiveTotal : baseAmount);
    const rawAmountPaid = Number(appointment.amountPaid != null ? appointment.amountPaid : (appointment.appointmentCompletionReport?.amountPaid || 0));
    const effectiveAmountPaid = (isCompleted && rawAmountPaid <= 0 && expectedTotal > 0) ? expectedTotal : rawAmountPaid;
    const amountPaid = effectiveAmountPaid;
    const diff = effectiveAmountPaid - baseAmount;
    const bookedByName = (appointment as any).bookedByInfo?.name || (appointment.provider ? `${appointment.provider.firstName} ${appointment.provider.lastName}` : t('Σύστημα', 'System'));
    const hasBaseAmount = baseAmount > 0;

    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Euro size={14} className="text-[#CBFF38]" />
          <h3 className="text-[10px] font-black text-black uppercase tracking-[0.2em]">{t('Πληρωμή & Εξόφληση', 'Payment & Settlement')}</h3>
        </div>
        <div className="p-6 bg-white border border-gray-100 rounded-[32px] shadow-sm space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{t('Τρόπος πληρωμής', 'Payment Method')}</p>
              <p className="font-black text-gray-900 uppercase">
                {isVenue ? t('Πληρωμή στην κλινική', 'Pay at Venue (Clinic)') : (appointment.paymentMethod ? ((isGreek && PAYMENT_METHOD_LABELS_EL[String(appointment.paymentMethod).toLowerCase()]) || appointment.paymentMethod.replace('_', ' ')) : t('Δεν έχει οριστεί', 'Not Specified'))}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                {isCompleted ? t('Τελικό ποσό που καταβλήθηκε', 'Final Amount Paid') : (isVenue ? t('Οφειλόμενο ποσό στην κλινική', 'Amount Due at Venue') : (rawAmountPaid > 0 ? t('Καταβληθέν ποσό', 'Amount Paid') : t('Συνολικό ποσό', 'Total Amount')))}
              </p>
              <p className={`font-black text-xl ${(!isCompleted && rawAmountPaid <= 0) ? 'text-amber-600' : 'text-emerald-600'}`}>
                €{((!isCompleted && rawAmountPaid <= 0) ? expectedTotal : effectiveAmountPaid).toFixed(2)}
                {!isCompleted && rawAmountPaid <= 0 && (
                  <span className="text-[10px] font-bold text-amber-600 ml-2 uppercase tracking-widest block sm:inline">
                    {t('(Προς είσπραξη)', '(To Collect)')}
                  </span>
                )}
              </p>
            </div>
          </div>
          
          {amountPaid > 0 && hasBaseAmount && Math.abs(diff) > 0.01 && (
            <div className="pt-4 border-t border-gray-50 space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Σύνολο βασικών υπηρεσιών', 'Base Services Total')}</span>
                <span className="text-gray-900 font-black">€{baseAmount.toFixed(2)}</span>
              </div>
              {diff > 0 ? (
                <div className="flex justify-between text-xs">
                  <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Επιπλέον χρεώσεις / Φόροι', 'Extra Charges / Taxes')}</span>
                  <span className="text-rose-500 font-black">+ €{diff.toFixed(2)}</span>
                </div>
              ) : (
                <div className="flex justify-between text-xs">
                  <span className="text-gray-400 font-bold uppercase tracking-widest text-[9px]">{t('Έκπτωση', 'Discount Applied')}</span>
                  <div className="text-right">
                    <span className="text-emerald-500 font-black">- €{Math.abs(diff).toFixed(2)}</span>
                    <p className="text-[8px] text-gray-400 mt-0.5">{t('Εγκρίθηκε από', 'Authorized by')} {bookedByName}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  })()}

 {/* Additional Info / Comments */}
 {(appointment.notes || appointment.clinicNotes || appointment.appointmentCompletionReport?.notes || appointment.treatmentDetails?.notes) && (
 <div className="space-y-4">
 <div className="flex items-center gap-2">
 <FileText size={14} className="text-[#CBFF38]" />
 <h3 className="text-[10px] font-black text-black uppercase tracking-[0.2em]">{t('Σχόλια & Σημειώσεις', 'Comments & Notes')}</h3>
 </div>
 <div className="space-y-3">
 {appointment.notes && (
 <div className="p-5 bg-amber-50 border border-amber-100 rounded-[24px]">
 <p className="text-[10px] font-black uppercase tracking-widest text-amber-500 mb-1">{t('Σημείωση κράτησης', 'Booking Note')}</p>
 <p className="text-sm font-bold text-amber-900 leading-relaxed">"{appointment.notes}"
 </p>
 </div>
 )}
 
 {appointment.clinicNotes && (
 <div className="p-5 bg-blue-50 border border-blue-100 rounded-[24px]">
 <p className="text-[10px] font-black uppercase tracking-widest text-blue-500 mb-1">{t('Σχόλιο κλινικής', 'Clinic Comment')}</p>
 <p className="text-sm font-bold text-blue-900 leading-relaxed">"{appointment.clinicNotes}"
 </p>
 </div>
 )}

 {appointment.appointmentCompletionReport?.notes && (
 <div className="p-5 bg-emerald-50 border border-emerald-100 rounded-[24px]">
 <p className="text-[10px] font-black uppercase tracking-widest text-emerald-500 mb-1">{t('Αναφορά ολοκλήρωσης', 'Completion Report')}</p>
 <p className="text-sm font-bold text-emerald-900 leading-relaxed">"{appointment.appointmentCompletionReport.notes}"
 </p>
 </div>
 )}

 {appointment.treatmentDetails?.notes && !appointment.notes?.includes(appointment.treatmentDetails.notes) && (
 <div className="p-5 bg-gray-50 border border-gray-100 rounded-[24px]">
 <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1">{t('Στοιχεία θεραπείας', 'Treatment Details')}</p>
 <p className="text-sm font-bold text-gray-600 leading-relaxed">"{appointment.treatmentDetails.notes}"
 </p>
 </div>
 )}
 </div>
 </div>
 )}

 {/* Action History / Metadata */}
 <div className="pt-6 border-t border-gray-100 flex items-center justify-between">
 <div className="flex items-center gap-2 text-gray-400">
 <Shield size={12} />
 <span className="text-[9px] font-black uppercase tracking-widest">{t('Ασφαλή δεδομένα • Κρυπτογράφηση E2E', 'Data Secure • E2E Encrypted')}</span>
 </div>
 <div className="text-[9px] font-black text-gray-300 uppercase tracking-widest">
 {t('Τελευταία ενημέρωση', 'Last Updated')}: {formatDateTime(appointment.updatedAt)}
 </div>
 </div>
 </div>

 {/* Footer Actions */}
 <div className="p-8 bg-gray-50 border-t border-gray-100 flex gap-4">
 <button 
 onClick={onClose}
 className="flex-1 h-16 bg-white text-black border border-gray-200 rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-black hover:text-white transition-all shadow-sm"
 >
 {t('Κλείσιμο', 'Close Detail')}
 </button>
 <button 
 onClick={() => {
 window.print();
 }}
 className="px-8 h-16 bg-black text-[#CBFF38] rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-[#CBFF38] hover:text-black transition-all shadow-xl shadow-lime-500/10 flex items-center gap-2"
 >
 <ExternalLink size={18} />
 {t('Εκτύπωση αναφοράς', 'Print Report')}
 </button>
 </div>

 </div>
 </div>
 );
};

export default AppointmentDetailModal;

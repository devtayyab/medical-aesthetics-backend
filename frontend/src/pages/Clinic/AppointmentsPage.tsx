import { confirmDialog, promptDialog } from "@/components/molecules/ConfirmDialog";
import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '../../store';
import { fetchAppointments, updateAppointmentStatus } from '../../store/slices/clinicSlice';
import { AppointmentStatus } from '../../types/clinic.types';
import { hasPermission } from '../../utils/rolePermissions';
import { getClinicLocalDate, getClinicLocalTime } from '../../utils/clinicTime';

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_ABBR_EL = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
// Greek labels for the statuses that had no translation (display only; the codes are unchanged).
const EXTRA_STATUS_LABELS_EL: Record<string, string> = {
  pending_payment: 'Σε αναμονή πληρωμής',
  in_progress: 'Σε εξέλιξη',
  arrived: 'Προσήλθε',
  executed: 'Εκτελεσμένο',
  rescheduled: 'Επαναπρογραμματισμένο',
  deleted: 'Διαγραμμένο',
};
import { Calendar, Clock, User, Search, X } from 'lucide-react';
import AppointmentExecutionModal from '../../components/clinic/AppointmentExecutionModal';
import ClinicBookingModal from '../../components/clinic/ClinicBookingModal';
import RescheduleModal from '../../components/clinic/RescheduleModal';
import AppointmentDetailModal from '../../components/clinic/AppointmentDetailModal';
import { AuthState } from '../../store/slices/authSlice';
import { rescheduleAppointment } from '../../store/slices/clinicSlice';
import { formatTime } from "@/utils/formatters";

const AppointmentsPage: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
 const { appointments, isLoading, profile, myClinics } = useSelector((state: RootState) => state.clinic);
 const user = useSelector((state: RootState) => (state.auth as AuthState).user);

 const [selectedStatus, setSelectedStatus] = useState<string>('all');
 const [searchTerm, setSearchTerm] = useState('');
 // Staff -> Timeline opens this page with ?providerId=<staff id>: show that doctor's
 // appointments over all dates.
 const providerFilter = (() => {
 try { return new URLSearchParams(window.location.search).get('providerId') || ''; } catch { return ''; }
 })();
 // Opens on today and everything after it (like Fresha); past ones are in the History tab
 // (QA Y7). A date picked in the filter narrows the list to that day.
 const [selectedDate, setSelectedDate] = useState<string>('');
 const [activeTab, setActiveTab] = useState<'active' | 'completed'>('active');
 const [selectedAppointment, setSelectedAppointment] = useState<any>(null);
 const [showExecutionModal, setShowExecutionModal] = useState(false);
 const [showBookingModal, setShowBookingModal] = useState(false);
 const [showRescheduleModal, setShowRescheduleModal] = useState(false);
 const [showDetailModal, setShowDetailModal] = useState(false);
 const [isGreek, setIsGreek] = useState<boolean>(
   () => typeof window !== 'undefined' && localStorage.getItem('preferredLang') === 'el'
 );

 useEffect(() => {
   const handleLang = () => {
     setIsGreek(localStorage.getItem('preferredLang') === 'el');
   };
   window.addEventListener('storage', handleLang);
   window.addEventListener('languagechange', handleLang);
   return () => {
     window.removeEventListener('storage', handleLang);
     window.removeEventListener('languagechange', handleLang);
   };
 }, []);

 // The clinic chosen in the layout switcher (profile is reloaded on every switch), then the
 // user's own clinic.
 const userRole = user?.role?.toLowerCase();
 const clinicId = userRole === 'clinic_owner' 
 ? (user as any)?.ownedClinics?.[0]?.id 
 : (user as any)?.assignedClinicId;
 
 const storedClinicId = localStorage.getItem('activeClinicId');
 const validStoredId =
   storedClinicId && (!myClinics?.length || myClinics.some((c: any) => c.id === storedClinicId))
     ? storedClinicId
     : null;
 const activeClinicId = profile?.id || validStoredId || myClinics?.[0]?.id || clinicId || (appointments.length > 0 ? appointments[0]?.clinicId : null);

 const refreshAppointments = () => {
 const filters: any = {};
 if (selectedDate) filters.date = selectedDate;
 if (activeClinicId) filters.clinicId = activeClinicId;
 if (providerFilter) filters.providerId = providerFilter;
 dispatch(fetchAppointments(filters));
 };

 useEffect(() => {
 refreshAppointments();
 }, [dispatch, selectedDate, activeClinicId]);

 // Bucket by the appointment's CLINIC-local date, NOT the UTC date portion of the
 // ISO string. The backend intentionally over-fetches a ±1 day window, so filtering
 // here is what pins appointments to the selected day. Using the clinic timezone keeps
 // this consistent with how the appointment's day/time is displayed everywhere else,
 // and — critically — the tab COUNTS below are derived from this same date-filtered set
 // so "5 Active" can never disagree with the 1 row actually rendered.
 const dateFilteredAppointments = (appointments || []).filter((apt) => {
 if (selectedDate === '') return true;
 return getClinicLocalDate(apt.startTime, (apt as any).clinic?.timezone) === selectedDate;
 });

 // Upcoming = today (clinic-local) and later, not completed. History = earlier days or completed.
 const todayLocal = getClinicLocalDate(new Date().toISOString(), (profile as any)?.timezone);
 const isHistory = (a: any) =>
 String(a?.status || '').toLowerCase() === 'completed' ||
 getClinicLocalDate(a.startTime, a?.clinic?.timezone) < todayLocal;
 const counts = {
 active: dateFilteredAppointments.filter(a => !isHistory(a)).length,
 completed: dateFilteredAppointments.filter(a => isHistory(a)).length,
 };

 const filteredAppointments = dateFilteredAppointments.filter((apt) => {
 const status = apt.status.toLowerCase();

 // Tab filtering
 if (activeTab === 'active' && isHistory(apt)) return false;
 if (activeTab === 'completed' && !isHistory(apt)) return false;

 const matchesStatus = selectedStatus === 'all' || status === selectedStatus.toLowerCase();
 const matchesSearch =
 searchTerm === '' ||
 apt.client?.firstName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
 apt.client?.lastName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
 ((apt as any).treatmentLabel || apt.serviceName || apt.service?.treatment?.name || '').toLowerCase().includes(searchTerm.toLowerCase());

 return matchesStatus && matchesSearch;
 }).sort((a, b) => {
 // Upcoming: soonest first. History: most recent first.
 const diff = new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
 return activeTab === 'active' ? diff : -diff;
 });

 const handleConfirm = async (id: string) => {
 await dispatch(
 updateAppointmentStatus({
 id,
 status: AppointmentStatus.CONFIRMED,
 })
 );
 };

 const handleCancel = async (id: string) => {
 const apt: any = (appointments || []).find((a: any) => a.id === id);
 const isLate = apt?.startTime && new Date(apt.startTime).getTime() - Date.now() < 24 * 60 * 60 * 1000;
 const isPaid = Number(apt?.amountPaid || 0) > 0;
 const message = [
 isGreek ? 'Ακύρωση αυτού του ραντεβού;' : 'Are you sure you want to cancel this appointment?',
 isLate ? (isGreek ? 'Προσοχή: ακύρωση λιγότερο από 24 ώρες πριν (καθυστερημένη ακύρωση).' : 'Warning: less than 24 hours before the appointment (late cancellation).') : '',
 isPaid ? (isGreek ? 'Το ραντεβού έχει πληρωθεί. Η πληρωμή δεν αλλάζει, ο διαχειριστής αποφασίζει για επιστροφή.' : 'This appointment is paid. The payment stays as is; an admin decides on a refund.') : '',
 ].filter(Boolean).join('\n\n');
 if (await confirmDialog({ message, danger: true, confirmText: isGreek ? 'ΝΑΙ, ΑΚΥΡΩΣΗ' : 'Yes, cancel', cancelText: isGreek ? 'ΠΙΣΩ' : 'Back' })) {
 // Optional reason; the client sees it on the cancelled appointment (QA Y33).
 const reason = ((await promptDialog({ message: isGreek ? 'Λόγος ακύρωσης (προαιρετικό, το βλέπει ο πελάτης):' : 'Cancellation reason (optional, visible to the client):', multiline: true, confirmText: isGreek ? 'ΣΥΝΕΧΕΙΑ' : 'Continue', cancelText: isGreek ? 'ΠΑΡΑΛΕΙΨΗ' : 'Skip' })) || '').trim();
 await dispatch(
 updateAppointmentStatus({
 id,
 status: AppointmentStatus.CANCELLED,
 ...(reason ? { updateData: { reason } } : {}),
 })
 );
 }
 };

 const handleExecute = (appointment: any) => {
 setSelectedAppointment(appointment);
 setShowExecutionModal(true);
 };

 // (Removed unused statusColors)


 return (
 <div className="min-h-screen bg-[#F8FAFC]">
 {/* Refined Minimal Header */}
 <div className="relative pt-8 pb-16 px-6 md:px-10 border-b border-gray-100 bg-white">
 <div className="max-w-7xl mx-auto relative z-10">
 <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
 <div className="space-y-3">
 <div className="inline-flex items-center gap-2 px-3 py-1 bg-gray-50 rounded-full border border-gray-100">
 <div className="size-1.5 rounded-full bg-green-500" />
 <span className="text-[9px] font-black uppercase tracking-[0.2em] text-gray-400">{isGreek ? "Διαχείριση Ραντεβού" : "Appointment Management"}</span>
 </div>
 <div className="space-y-1">
 <h1 className="text-3xl md:text-5xl font-black uppercase tracking-tighter leading-none text-gray-900">{isGreek ? "Ραντεβού" : "Appointments"}</h1>
 <p className="text-gray-500 font-medium max-w-md text-sm">{isGreek ? "Διαχειριστείτε τα ραντεβού της κλινικής σας σε πραγματικό χρόνο." : "Manage your clinic's appointments in real time."}</p>
 </div>
 </div>
 {activeClinicId && (
 <button
 onClick={() => setShowBookingModal(true)}
 className="group h-12 px-6 bg-black text-white rounded-xl font-black uppercase text-[10px] tracking-widest hover:bg-[#CBFF38] hover:text-black transition-all shadow-lg flex items-center gap-3"
 >
 <Calendar className="transition-transform" size={16} />
 {isGreek ? "Νέο ραντεβού" : "Book Appointment"}
 </button>
 )}
 </div>

 {/* Tabs Section moved here from the incorrect location */}
 <div className="mt-12 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-1.5 bg-gray-50 rounded-2xl w-full sm:w-fit border border-gray-100">
 <button
 onClick={() => setActiveTab('active')}
 className={`px-4 sm:px-8 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center justify-center sm:justify-start gap-2 ${
 activeTab === 'active' 
 ? 'bg-black text-white shadow-xl shadow-black/10' 
 : 'text-gray-400 hover:text-gray-900'
 }`}
 >
 {isGreek ? 'ΕΠΟΜΕΝΑ' : 'Upcoming'}
 <span className={`px-1.5 py-0.5 rounded-md text-[8px] ${activeTab === 'active' ? 'bg-[#CBFF38] text-black' : 'bg-gray-100 text-gray-400'}`}>
 {counts.active}
 </span>
 </button>
 <button
 onClick={() => setActiveTab('completed')}
 className={`px-4 sm:px-8 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center justify-center sm:justify-start gap-2 ${
 activeTab === 'completed' 
 ? 'bg-black text-white shadow-xl shadow-black/10' 
 : 'text-gray-400 hover:text-gray-900'
 }`}
 >
 {isGreek ? 'ΙΣΤΟΡΙΚΟ' : 'History'}
 <span className={`px-1.5 py-0.5 rounded-md text-[8px] ${activeTab === 'completed' ? 'bg-[#CBFF38] text-black' : 'bg-gray-100 text-gray-400'}`}>
 {counts.completed}
 </span>
 </button>
 </div>
 </div>
 </div>

 {/* Filter Bar */}
 <div className="max-w-7xl mx-auto px-6 md:px-10 mt-8 relative z-20 space-y-8 pb-16">
 <div className="bg-white p-3 rounded-2xl border border-gray-100 flex flex-wrap items-center gap-3 shadow-sm">
 <div className="relative flex-1 min-w-[240px]">
 <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
 <input
 type="text"
 placeholder={isGreek ? "Αναζήτηση..." : "Search..."}
 value={searchTerm}
 onChange={(e) => setSearchTerm(e.target.value)}
 className="w-full pl-10 pr-4 h-11 bg-gray-50 border-none rounded-xl focus:ring-1 focus:ring-black font-semibold text-xs"
 />
 </div>

 <select
 value={selectedStatus}
 onChange={(e) => setSelectedStatus(e.target.value)}
 className="h-11 px-4 bg-gray-50 border-none rounded-xl focus:ring-1 focus:ring-black font-black uppercase text-[9px] tracking-widest appearance-none cursor-pointer min-w-[140px]"
 >
 <option value="all">{isGreek ? "Κατάσταση" : "Status"}</option>
 <option value="pending">{isGreek ? "Σε αναμονή" : "Pending"}</option>
 <option value="confirmed">{isGreek ? "Επιβεβαιωμένο" : "Confirmed"}</option>
 <option value="completed">{isGreek ? "Ολοκληρωμένο" : "Completed"}</option>
 <option value="cancelled">{isGreek ? "Ακυρωμένο" : "Cancelled"}</option>
 </select>

 <input
 type="date"
 value={selectedDate}
 onChange={(e) => setSelectedDate(e.target.value)}
 className="h-11 px-4 bg-gray-50 border-none rounded-xl focus:ring-1 focus:ring-black font-black uppercase text-[9px] tracking-widest cursor-pointer"
 />

 <button
 onClick={() => {
 setSelectedStatus('all');
 setSearchTerm('');
 setSelectedDate('');
 }}
 className="h-11 px-5 border border-gray-100 text-gray-400 rounded-xl font-black uppercase text-[9px] tracking-widest hover:bg-black hover:text-[#CBFF38] transition-all"
 >
 {isGreek ? "Επαναφορά" : "Reset"}
 </button>
 </div>

 {/* Appointments List */}
 {isLoading ? (
 <div className="flex flex-col items-center justify-center py-40 gap-4 bg-white rounded-[48px] shadow-sm border border-gray-100">
 <div className="size-10 border-4 border-[#CBFF38] border-t-transparent rounded-full animate-spin" />
 <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{isGreek ? "Φόρτωση ραντεβού..." : "Loading appointments..."}</p>
 </div>
 ) : filteredAppointments.length === 0 ? (
 <div className="bg-white rounded-[40px] p-20 text-center border border-gray-100 shadow-sm">
 <div className="size-20 bg-gray-50 rounded-[32px] flex items-center justify-center mx-auto mb-6 text-gray-200">
 <Calendar size={32} />
 </div>
 <h3 className="text-xl font-black uppercase tracking-tighter text-gray-900 mb-2">{isGreek ? "Δεν υπάρχουν ραντεβού" : "No Appointments"}</h3>
 <p className="text-gray-400 font-medium mb-4">{isGreek ? "Κανένα ραντεβού δεν ταιριάζει με τα τρέχοντα φίλτρα." : "No appointments match your current filters."}</p>
 {activeTab === 'active' && counts.completed > 0 && (
 <button 
 onClick={() => setActiveTab('completed')}
 className="px-6 py-3 bg-gray-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-[#CBFF38] hover:text-black transition-all"
 >
 {isGreek ? `ΙΣΤΟΡΙΚΟ (${counts.completed})` : `View history (${counts.completed})`}
 </button>
 )}
 {activeTab === 'completed' && counts.active > 0 && (
 <button 
 onClick={() => setActiveTab('active')}
 className="px-6 py-3 bg-gray-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-[#CBFF38] hover:text-black transition-all"
 >
 {isGreek ? `ΕΠΟΜΕΝΑ (${counts.active})` : `View upcoming (${counts.active})`}
 </button>
 )}
 </div>
 ) : (
 <div className="space-y-6">
 {filteredAppointments.map((appointment) => (
 <AppointmentCard
 key={appointment.id}
 appointment={appointment}
 user={user}
 isGreek={isGreek}
 onConfirm={() => handleConfirm(appointment.id)}
 onCancel={() => handleCancel(appointment.id)}
 onExecute={() => handleExecute(appointment)}
 onReschedule={() => {
 setSelectedAppointment(appointment);
 setShowRescheduleModal(true);
 }}
 onOverview={() => {
 setSelectedAppointment(appointment);
 setShowDetailModal(true);
 }}
 onNoShow={async () => {
 if (await confirmDialog(isGreek ? 'Σήμανση του πελάτη ως «Μη προσέλευση»;' : 'Mark this client as No Show?')) {
 await dispatch(updateAppointmentStatus({ id: appointment.id, status: AppointmentStatus.NO_SHOW }));
 }
 }}
 />
 ))}
 </div>
 )}
 </div>

 {/* Modals remain the same but ensure they match later if needed */}
 {showExecutionModal && selectedAppointment && (
 <AppointmentExecutionModal
 appointment={selectedAppointment}
 onClose={() => setShowExecutionModal(false)}
 onComplete={() => {
 setShowExecutionModal(false);
 refreshAppointments();
 }}
 />
 )}

 {showDetailModal && selectedAppointment && (
 <AppointmentDetailModal
 appointment={selectedAppointment}
 onClose={() => setShowDetailModal(false)}
 onUpdated={refreshAppointments}
 />
 )}

 {showRescheduleModal && selectedAppointment && (
 <RescheduleModal
 appointment={selectedAppointment}
 onClose={() => setShowRescheduleModal(false)}
 onReschedule={async (startTime, endTime, reason) => {
 await dispatch(rescheduleAppointment({
 id: selectedAppointment.id,
 startTime,
 endTime,
 reason
 })).unwrap();
 setShowRescheduleModal(false);
 refreshAppointments();
 }}
 />
 )}

 {showBookingModal && activeClinicId && (
 <ClinicBookingModal
 isOpen={showBookingModal}
 clinicId={activeClinicId}
 onClose={() => setShowBookingModal(false)}
 onSuccess={() => {
 setShowBookingModal(false);
 refreshAppointments();
 }}
 />
 )}
 </div>
 );
};

/* --- Sub-Components --- */

const AppointmentCard = ({ appointment, user, isGreek, onConfirm, onCancel, onExecute, onReschedule, onNoShow, onOverview }: any) => {
 const isPlatform = appointment.appointmentSource === 'platform_broker';
 const status = appointment.status.toLowerCase();
 const isBlocked = !!appointment.isBlocked;

 // ── Blocked Time Card ────────────────────────────────────────────────────
 if (isBlocked) {
 const startTime = new Date(appointment.startTime);
 const endTime = new Date(appointment.endTime || appointment.startTime);
 const fmt = (d: Date) => formatTime(d);

 return (
 <div className="bg-red-50 border border-red-200 rounded-2xl flex flex-col md:flex-row md:items-center gap-6 overflow-hidden relative">
 {/* Red left stripe */}
 <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-red-500" />

 {/* Time node */}
 <div className="flex flex-col items-center justify-center size-16 bg-red-500 rounded-xl text-white shrink-0 ml-4 my-5">
 <span className="text-[7px] font-black uppercase tracking-widest opacity-70">
 {startTime.toLocaleDateString(isGreek ? 'el-GR' : [], { month: 'short' })}
 </span>
 <span className="text-xl font-black tracking-tighter leading-none my-0.5">
 {startTime.getDate()}
 </span>
 <span className="text-[7px] font-black">{fmt(startTime)}</span>
 </div>

 {/* Content */}
 <div className="flex-1 min-w-0 py-5 px-4 md:px-0">
 <div className="flex items-center gap-2 mb-2">
 <span className="px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-widest border bg-red-500 text-white border-red-500">
 {isGreek ? "Αποκλεισμένο" : "Blocked"}
 </span>
 <span className="text-[8px] font-black text-red-300 uppercase tracking-widest">
 #{appointment.id.slice(0, 8)}
 </span>
 </div>

 <h4 className="text-base font-black uppercase tracking-tighter text-red-700 mb-1">
 🚫 {isGreek ? "Αποκλεισμένη ώρα" : "Blocked Time"}
 </h4>

 <p className="text-xs text-red-500 font-semibold">
 {fmt(startTime)} — {fmt(endTime)}
 {appointment.reason || appointment.notes
 ? <span className="ml-2 text-red-400">· {appointment.reason || appointment.notes}</span>
 : null}
 </p>
 </div>

 {/* No action buttons — just overview */}
 <div className="shrink-0 md:border-l border-red-200 pl-4 md:pl-6 pr-5 py-5">
 <button
 onClick={onOverview}
 className="h-9 px-4 bg-red-100 text-red-600 rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-red-500 hover:text-white transition-all"
 >
 {isGreek ? "Λεπτομέρειες" : "Details"}
 </button>
 </div>
 </div>
 );
 }

 // ── Normal Appointment Card ──────────────────────────────────────────────
 return (
 <div className={`bg-white rounded-2xl border transition-all duration-300 group relative flex flex-col md:flex-row md:items-center gap-6 overflow-hidden ${
 status === 'confirmed' ? 'border-green-200 shadow-sm' :
 status === 'cancelled' ? 'border-red-100 opacity-60 grayscale-[0.5]' :
 status === 'pending' ? 'border-amber-100' : 'border-gray-100 hover:border-gray-300'
 } ${isPlatform ? 'ring-1 ring-[#CBFF38]/30 shadow-md' : ''}`}>
 
 {/* Status Stripe */}
 <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${
 status === 'confirmed' ? 'bg-green-500' :
 status === 'cancelled' ? 'bg-red-500' :
 status === 'pending' ? 'bg-amber-500' :
 status === 'completed' ? 'bg-[#CBFF38]' : 'bg-gray-200'
 }`} />

 {/* Temporal Node */}
 <div className="flex flex-col items-center justify-center size-16 bg-black rounded-xl text-[#CBFF38] shrink-0 group-hover:scale-105 transition-transform ml-4 my-5">
 <span className="text-[7px] font-black uppercase tracking-widest opacity-60">
 {(isGreek ? MONTH_ABBR_EL : MONTH_ABBR)[parseInt(getClinicLocalDate(appointment.startTime, (appointment as any).clinic?.timezone).slice(5, 7), 10) - 1]}
 </span>
 <span className="text-xl font-black tracking-tighter leading-none my-0.5">
 {parseInt(getClinicLocalDate(appointment.startTime, (appointment as any).clinic?.timezone).slice(8, 10), 10)}
 </span>
 <span className="text-[7px] font-black">
 {(() => {
 const { hour, minute } = getClinicLocalTime(appointment.startTime, (appointment as any).clinic?.timezone);
 return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
 })()}
 </span>
 </div>

 {/* Content Cluster */}
 <div className="flex-1 min-w-0 px-4 md:px-0">
 <div className="flex items-center gap-2 mb-3">
 <span className={`px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-widest border ${
 status === 'confirmed' ? 'bg-[#CBFF38] text-black border-[#CBFF38]' :
 status === 'pending' ? 'bg-black text-[#CBFF38] border-black' : 'bg-gray-50 text-gray-400 border-gray-100'
 }`}>
 {(() => {
    const s = (appointment.status || '').toLowerCase();
    if (s === 'pending') return isGreek ? 'Σε αναμονή' : 'Pending';
    if (s === 'confirmed') return isGreek ? 'Επιβεβαιωμένο' : 'Confirmed';
    if (s === 'completed') return isGreek ? 'Ολοκληρωμένο' : 'Completed';
    if (s === 'cancelled') return isGreek ? 'Ακυρωμένο' : 'Cancelled';
    if (s === 'no_show') return isGreek ? 'Μη προσέλευση' : 'No Show';
    if (isGreek && EXTRA_STATUS_LABELS_EL[s]) return EXTRA_STATUS_LABELS_EL[s];
    return appointment.status.replace('_', ' ');
  })()}
 </span>
 {isPlatform && (
 <span className="px-2 py-0.5 bg-gray-900 text-[#CBFF38] text-[7px] font-black rounded-full uppercase tracking-widest">
 Diamond
 </span>
 )}
 <span className="text-[8px] font-black text-gray-300 uppercase tracking-widest">
 #{appointment.id.slice(0, 8)}
 </span>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
 <div className="space-y-0.5">
 <p className="text-[7px] font-black uppercase tracking-widest text-gray-400">{isGreek ? "Ασθενής" : "Patient"}</p>
 <h4 className="text-sm font-black uppercase tracking-tighter text-gray-900 truncate">
 {`${appointment.client?.firstName} ${appointment.client?.lastName}`}
 </h4>
 </div>

 <div className="space-y-0.5">
 <p className="text-[7px] font-black uppercase tracking-widest text-gray-400">{isGreek ? "Θεραπεία" : "Treatment"}</p>
 <h4 className="text-sm font-black uppercase tracking-tighter text-gray-900 truncate">
 {appointment.treatmentLabel || appointment.serviceName || appointment.service?.treatment?.name}
 </h4>
 <div className="text-[9px] font-bold text-black bg-[#CBFF38] inline-block px-1 rounded-sm mt-0.5">€{appointment.totalAmount}{appointment.durationMinutes ? ` · ${appointment.durationMinutes} ${isGreek ? 'λεπτά' : 'min'}` : ''}</div>
 {appointment.doctorName && (
 <p className="text-[8px] font-bold text-gray-500 truncate mt-0.5">{isGreek ? 'Ιατρός' : 'Doctor'}: {appointment.doctorName}</p>
 )}
 </div>

 <div className="space-y-0.5 hidden lg:block">
 <p className="text-[7px] font-black uppercase tracking-widest text-gray-400">{isGreek ? "Υπεύθυνος ραντεβού" : "Assigned Staff Member"}</p>
 <div className="flex items-center gap-1.5">
 <div className="size-4 bg-gray-50 rounded-full flex items-center justify-center border border-gray-100">
 <User size={8} className="text-gray-400" />
 </div>
 <span className="text-[9px] font-black uppercase text-gray-600">
 {appointment.bookedByInfo ? appointment.bookedByInfo.name : (isGreek ? 'Απευθείας Κράτηση' : 'Direct Booking')}
 </span>
 </div>
 {appointment.executedByName && (
   <p className="text-[7.5px] font-semibold text-emerald-600 truncate">
     {isGreek ? 'Εκτελέστηκε: ' : 'Exec: '}{appointment.executedByName}
   </p>
 )}
 </div>
 </div>
 </div>

 {/* Control Layer */}
 <div className="flex flex-wrap items-center gap-2 shrink-0 md:border-l border-gray-100 pl-4 md:pl-6 pr-5 py-5">
 {!isBlocked && (
 <>
 {status === 'pending' && hasPermission(user?.role, 'canConfirmAppointments') && (
 <button onClick={onConfirm} className="h-9 px-4 bg-black text-[#CBFF38] rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-[#CBFF38] hover:text-black transition-all">
 {isGreek ? "Επιβεβαίωση" : "Confirm"}
 </button>
 )}
 {/* Complete / execute / payment only from the appointment start time */}
 {status === 'confirmed' && hasPermission(user?.role, 'canCompleteAppointments') && new Date(appointment.startTime).getTime() <= Date.now() && (() => {
    const isVenue = String(appointment.paymentMethod || '').toLowerCase() === 'venue';
    const isPaid = !isVenue && (
      Number(appointment.amountPaid) > 0 || 
      Number(appointment.appointmentCompletionReport?.amountPaid) > 0 ||
      (appointment.appointmentSource === 'platform_broker' && appointment.paymentMethod === 'CARD' && Number(appointment.amountPaid || appointment.totalAmount || 0) > 0)
    );
    return (
      <button onClick={onExecute} className={`h-9 px-4 text-[9px] font-black uppercase tracking-widest rounded-lg transition-all ${
        isPaid 
          ? 'bg-emerald-400 text-black hover:bg-black hover:text-emerald-400' 
          : 'bg-[#CBFF38] text-black hover:bg-black hover:text-[#CBFF38]'
      }`}>
        {isPaid ? (isGreek ? "Ολοκλήρωση" : "Complete") : (isGreek ? "Εκτέλεση" : "Execute")}
      </button>
    );
  })()}
 {['pending', 'confirmed'].includes(status) && (
 <div className="flex gap-1.5">
 <button onClick={onReschedule} className="size-9 bg-gray-50 text-gray-400 rounded-lg flex items-center justify-center hover:bg-black hover:text-[#CBFF38] transition-all border border-gray-100">
 <Clock size={14} />
 </button>
 <button onClick={onCancel} className="size-9 bg-gray-50 text-red-400 rounded-lg flex items-center justify-center hover:bg-red-500 hover:text-white transition-all border border-gray-100">
 <X size={14} />
 </button>
 </div>
 )}
 </>
 )}
 <button onClick={onOverview} className="h-9 px-4 bg-gray-100 text-gray-600 rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-black hover:text-white transition-all">
 {isGreek ? "Προβολή" : "Overview"}
 </button>
 </div>
 </div>
 );
};

export default AppointmentsPage;


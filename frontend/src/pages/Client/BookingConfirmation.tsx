import React, { useEffect, useState } from"react";
import { useLocation, useNavigate, Link } from"react-router-dom";
import { Button } from"@/components/atoms/Button/Button";
import { FaCheckCircle, FaCalendarAlt, FaClock, FaMapMarkerAlt, FaChevronLeft, FaStar, FaShareAlt, FaCalendarPlus } from"react-icons/fa";
import { css } from"@emotion/css";
import { formatWeekdayDate, formatTime } from"@/utils/formatters";
import { getPreferredLanguage } from"@/utils/language";
import { downloadIcs, googleCalendarUrl, formatClinicLocation, type CalendarEventInput } from"@/utils/calendarExport";

const containerStyle = css`
 max-width: 650px;
 margin: 0 auto;
 padding: 12px 0.75rem 32px 0.75rem;
 @media (min-width: 640px) {
 padding: 32px 1rem;
 }
`;

const successCard = css`
 background: white;
 border-radius: 20px;
 padding: 16px 14px;
 @media (min-width: 640px) {
 border-radius: 24px;
 padding: 32px;
 }
 text-align: center;
 box-shadow: 0 10px 40px rgba(0,0,0,0.03);
 border: 1px solid #f0f0f0;
 position: relative;
 overflow: hidden;
`;

const detailRow = css`
 display: flex;
 align-items: center;
 gap: 10px;
 padding: 10px 12px;
 @media (min-width: 640px) {
 padding: 16px;
 gap: 12px;
 }
 background: #fdfdfd;
 border-radius: 14px;
 @media (min-width: 640px) {
 border-radius: 16px;
 }
 border: 1px solid #f7f7f7;
`;

interface Appointment {
 id: string;
 clinicId: string;
 serviceId: string;
 startTime: string;
 endTime: string;
 status: string;
 /** True only when the server will really email the client about this booking. */
 confirmationEmailExpected?: boolean;
 startTimeDisplay?: string;
 serviceName?: string;
 clinic?: {
 name: string;
 address?: any;
 };
 services?: Array<{ name?: string; treatment?: { name?: string } }>;
 service?: {
 name: string;
 };
 clientDetails?: {
 fullName: string;
 email: string;
 phone: string;
 };
}

// Shows the real booking status: a new online booking waits for the clinic, so it is
// "Pending confirmation" until staff confirm it.
const getStatusLabel = (status: string | undefined, isGreek: boolean) => {
 const s = (status || '').toUpperCase();
 if (s === 'CONFIRMED') return isGreek ? 'Επιβεβαιωμένο' : 'Confirmed';
 if (s === 'PENDING_PAYMENT') return isGreek ? 'Αναμονή πληρωμής' : 'Awaiting payment';
 return isGreek ? 'Αναμονή επιβεβαίωσης' : 'Pending confirmation';
};

const BookingConfirmation: React.FC = () => {
 const location = useLocation();
 const isGreek = typeof window !== 'undefined' && localStorage.getItem('preferredLang') === 'el';
 const navigate = useNavigate();
 const [appointment, setAppointment] = useState<Appointment | null>(null);
 const [isLoading, setIsLoading] = useState(true);

 useEffect(() => {
 if (location.state?.appointment) {
 setAppointment(location.state.appointment);
 } else {
 // Opened without a booking (refresh, back button): her appointments, not an empty search.
 navigate('/appointments', { replace: true });
 }
 setIsLoading(false);
 }, [location.state, navigate]);

 const buildCalendarEvent = (appt: Appointment): CalendarEventInput => {
 const treatmentNames = (appt.services || [])
 .map((s) => s?.treatment?.name || s?.name)
 .filter(Boolean) as string[];
 const treatments = treatmentNames.length > 0
 ? treatmentNames.join(" + ")
 : appt.service?.name || appt.serviceName || "Treatment";
 return {
 id: appt.id,
 title: `${treatments} - ${appt.clinic?.name || "BeautyDoctors"}`,
 start: appt.startTime,
 end: appt.endTime,
 location: formatClinicLocation(appt.clinic),
 description: `BeautyDoctors appointment\nTreatment: ${treatments}\nRef: #${appt.id.slice(-8).toUpperCase()}`,
 };
 };

 if (isLoading || !appointment) {
 return (
 <div className="min-h-screen flex items-center justify-center bg-[#F7FAFC]">
 <div className="text-sm font-black uppercase tracking-tighter text-gray-400 animate-pulse">
 {isGreek ? 'Ολοκλήρωση στοιχείων...' : 'Finalizing Details...'}
 </div>
 </div>
 );
 }

 // Set by the create-appointment response; missing/false = no email is being sent.
 const emailExpected = appointment.confirmationEmailExpected === true;
 // A customer's online booking waits for our team; only a confirmed one says "confirmed".
 const isConfirmed = (appointment.status || '').toUpperCase() === 'CONFIRMED';
 const stepOffset = (isConfirmed ? 0 : 1) + (emailExpected ? 1 : 0);
 const stepCols = ['grid-cols-2', 'grid-cols-3', 'grid-cols-2 sm:grid-cols-4'][stepOffset];

 return (
 <div className="min-h-screen bg-[#F7FAFC]">
 <div className={containerStyle}>
  <div className="mb-4 sm:mb-8">
  <button onClick={() => navigate('/search')} className="group flex items-center gap-2 sm:gap-3 text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-black transition-all">
  <div className="size-7 sm:size-8 rounded-full border border-gray-200 flex items-center justify-center group-hover:border-black transition-all">
  <FaChevronLeft size={9} />
  </div>
  {isGreek ? 'Πίσω στην αναζήτηση' : 'Back to Search'}
  </button>
  </div>

  <div className={successCard}>
  <div className="absolute top-0 left-0 w-full h-1.5 bg-[#CBFF38]" />

  <div className="relative mb-4 sm:mb-6">
  <div className="size-12 sm:size-16 rounded-full bg-lime-50 flex items-center justify-center mx-auto animate-in zoom-in-50 duration-500">
  <FaCheckCircle className="text-[#CBFF38]" size={28} />
  </div>
  <div className="absolute -top-1 left-1/2 translate-x-2 size-5 sm:size-6 bg-black text-white rounded-full flex items-center justify-center animate-bounce shadow-xl">
  <FaStar size={9} className="text-[#CBFF38]" />
  </div>
  </div>

  <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tighter text-gray-900 mb-2 px-2">
  {(appointment.status || '').toUpperCase() === 'CONFIRMED'
   ? (isGreek ? 'Το ραντεβού επιβεβαιώθηκε' : 'Booking confirmed')
   : (isGreek ? 'Λάβαμε το αίτημά σας' : 'We have received your request')}
  </h1>
  {!isConfirmed && (
  <p className="text-xs sm:text-sm font-semibold text-gray-600 mb-3 px-2">
  {isGreek ? 'Θα σας ενημερώσουμε μόλις επιβεβαιωθεί.' : 'We will notify you as soon as it is confirmed.'}
  </p>
  )}
  <div className="flex flex-wrap justify-center gap-2 mb-4 sm:mb-8">
  <p className="text-gray-500 font-bold uppercase text-[8px] sm:text-[9px] tracking-[0.2em] bg-gray-50 px-2.5 py-1 rounded-md">
  {isGreek ? 'Κατάσταση' : 'Status'}: {getStatusLabel(appointment.status, isGreek)}
  </p>
  <p className="text-gray-500 font-bold uppercase text-[8px] sm:text-[9px] tracking-[0.2em] bg-gray-50 px-2.5 py-1 rounded-md">
  {isGreek ? 'Κωδικός' : 'Ref'}: #{appointment.id.slice(-8).toUpperCase()}
  </p>
  </div>

  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3 mb-4 sm:mb-8 text-left">
  <div className={detailRow}>
  <div className="size-9 sm:size-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0">
  <FaCalendarAlt className="text-gray-400" size={13} />
  </div>
  <div>
  <p className="text-[9px] font-black uppercase text-gray-400 tracking-widest">{isGreek ? 'Ημερομηνία' : 'Date'}</p>
  <p className="font-black text-black uppercase text-xs sm:text-sm">
  {formatWeekdayDate(appointment.startTime)}
  </p>
  </div>
  </div>

  <div className={detailRow}>
  <div className="size-9 sm:size-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0">
  <FaClock className="text-gray-400" size={13} />
  </div>
  <div>
  <p className="text-[9px] font-black uppercase text-gray-400 tracking-widest">{isGreek ? 'Ώρα' : 'Time'}</p>
  <p className="font-black text-black uppercase text-xs sm:text-sm">
  {formatTime(appointment.startTime) || appointment.startTimeDisplay}
  </p>
  </div>
  </div>

  <div className={`${detailRow} md:col-span-2`}>
  <div className="size-9 sm:size-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0">
  <FaMapMarkerAlt className="text-gray-400" size={13} />
  </div>
  <div className="min-w-0 flex-1">
  <p className="text-[8px] sm:text-[9px] font-black uppercase text-gray-400 tracking-widest">{isGreek ? 'Στοιχεία ραντεβού' : 'Appointment Details'}</p>
  <p className="font-black text-black uppercase truncate text-xs sm:text-sm">{appointment.service?.name || appointment.serviceName || (isGreek ? 'Θεραπεία' : 'Treatment')}</p>
  <p className="text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase">{appointment.clinic?.name || (isGreek ? 'Κλινική' : 'Clinic')}</p>
  </div>
  </div>
  </div>

  {/* Discreet Medical Assessment Note */}
  <div className="mb-6 p-3.5 rounded-xl bg-gray-50 border border-gray-100 text-left">
    <p className="text-[10px] text-gray-500 font-medium leading-relaxed">
      {getPreferredLanguage() === 'el'
        ? "* Η διενέργεια της θεραπείας προϋποθέτει ιατρική αξιολόγηση και ενημερωμένη συναίνεση. Ο θεράπων ιατρός δύναται να επιβεβαιώσει, να τροποποιήσει ή να μην πραγματοποιήσει την επιλεγμένη θεραπεία."
        : "* Proceeding with the treatment requires a medical assessment and informed consent. The treating physician may confirm, modify, or decide not to perform the selected treatment."}
    </p>
  </div>

  <div className="space-y-3 sm:space-y-4 mb-6 sm:mb-8 border-t border-gray-100 pt-4 sm:pt-8">
  <h3 className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2 sm:mb-4">{getPreferredLanguage() === 'el' ? "Τι ακολουθεί;" : "What happens next?"}</h3>
  {/* The email step appears only when the server reports that an email is really being sent
      (confirmationEmailExpected); otherwise nothing about email is shown. */}
  <div className={`grid ${stepCols} gap-x-2 gap-y-4 sm:gap-4`}>
 {!isConfirmed && (
 <div>
 <div className="size-6 rounded-full bg-[#121212] text-[#CBFF38] flex items-center justify-center font-black text-[10px] mx-auto mb-2">1</div>
 <p className="text-[9px] font-black uppercase tracking-tighter leading-tight text-gray-600">
 {isGreek ? <>Επιβεβαίωση από <br /> την ομάδα μας</> : <>Confirmation <br /> by our team</>}
 </p>
 </div>
 )}
 {emailExpected && (
 <div>
 <div className="size-6 rounded-full bg-[#121212] text-[#CBFF38] flex items-center justify-center font-black text-[10px] mx-auto mb-2">{isConfirmed ? 1 : 2}</div>
 <p className="text-[9px] font-black uppercase tracking-tighter leading-tight text-gray-600">
 {isGreek ? 'Σας στείλαμε email με το αίτημά σας' : 'An email with your request has been sent'}
 </p>
 </div>
 )}
 <div>
 <div className="size-6 rounded-full bg-[#121212] text-[#CBFF38] flex items-center justify-center font-black text-[10px] mx-auto mb-2">{stepOffset + 1}</div>
 <p className="text-[9px] font-black uppercase tracking-tighter leading-tight text-gray-600">
 {isGreek ? <>Προσθήκη στο <br /> ημερολόγιό σας</> : <>Sync to <br /> Your Calendar</>}
 </p>
 </div>
 <div>
 <div className="size-6 rounded-full bg-[#121212] text-[#CBFF38] flex items-center justify-center font-black text-[10px] mx-auto mb-2">{stepOffset + 2}</div>
 <p className="text-[9px] font-black uppercase tracking-tighter leading-tight text-gray-600">
 {isGreek ? <>Άφιξη 10 λεπτά <br /> πριν τη θεραπεία</> : <>Arrival 10m <br /> Prior Treatment</>}
 </p>
 </div>
 </div>
 </div>

 <div className="flex flex-col sm:flex-row gap-3">
 <Button
 fullWidth
 className="bg-[#121212] text-[#CBFF38] hover:bg-black h-12 rounded-xl font-black uppercase tracking-[0.2em] text-[10px] transition-all"
 onClick={() => navigate('/appointments')}
 >
 {isConfirmed
 ? (isGreek ? 'Το ραντεβού επιβεβαιώθηκε' : 'Appointment confirmed')
 : (isGreek ? 'Τα ραντεβού μου' : 'My appointments')}
 </Button>
 <div className="flex gap-3 flex-1">
 <Button variant="outline" className="flex-1 h-12 rounded-xl border-gray-200 hover:border-black hover:text-black transition-all">
 <FaShareAlt size={14}/>
 </Button>
 <Button
 variant="outline"
 title={isGreek ? 'Προσθήκη στο ημερολόγιο (.ics: Apple, Outlook)' : 'Add to calendar (.ics: Apple, Outlook)'}
 aria-label={isGreek ? 'Προσθήκη στο ημερολόγιο' : 'Add to calendar'}
 onClick={() => downloadIcs(buildCalendarEvent(appointment))}
 className="flex-1 h-12 rounded-xl border-gray-200 hover:border-black hover:text-black transition-all"
 >
 <FaCalendarPlus size={14}/>
 </Button>
 <a
 href={googleCalendarUrl(buildCalendarEvent(appointment))}
 target="_blank"
 rel="noopener noreferrer"
 title={isGreek ? 'Προσθήκη στο Google Calendar' : 'Add to Google Calendar'}
 className="flex-1 h-12 rounded-xl border border-gray-200 hover:border-black text-[10px] font-black uppercase tracking-widest flex items-center justify-center transition-all"
 >
 Google
 </a>
 </div>
 </div>
 </div>

 <div className="mt-12 text-center">
 <Link to="/search" className="text-xs font-black uppercase tracking-widest text-gray-400 hover:text-black transition-all border-b border-gray-200 pb-1">
 {isGreek ? 'Κλείστε άλλη θεραπεία' : 'Book another treatment'}
 </Link>
 </div>
 </div>
 </div>
 );
};

export default BookingConfirmation;

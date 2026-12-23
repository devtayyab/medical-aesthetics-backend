import { AppointmentBalanceBox } from '@/components/crm/AppointmentBalanceBox';
import { confirmDialog } from '@/components/molecules/ConfirmDialog';
import { leadStatusLabel } from '@/constants/leadStatus';
import React, { useEffect, useState } from"react";
import { useDispatch, useSelector } from"react-redux";
import {
 Clock, Tag, Mail, Phone, Calendar,
 ArrowRight, User, Users, Plus, CreditCard,
 AlertCircle, FileText, Check, X,
 MoreHorizontal, Trash2, PhoneCall,
 Activity, CheckCircle, Repeat, Bell,
 ClipboardCheck, ShieldCheck, MessageSquare, MessageCircle,
 ChevronDown, ArrowLeft, UserPlus, DollarSign, CalendarDays, Briefcase, Lock, Edit2
} from"lucide-react";
import { Button } from"@/components/atoms/Button/Button";
import { Card, CardContent, CardHeader, CardTitle } from"@/components/molecules/Card/Card";
import { Badge } from"@/components/atoms/Badge";
import { Input } from"@/components/atoms/Input/Input";
import { Select } from"@/components/atoms/Select/Select";
import { Textarea } from"@/components/atoms/Textarea";



import type { Lead, Customer, CustomerSummary, CommunicationLog, CrmAction } from"@/types";
import type { RootState, AppDispatch } from"@/store";
import { sanitizeHtml } from"@/utils/sanitizeHtml";
import {
 fetchCustomerRecord,
 createAction,
 logCommunication,
 updateLead,
 addCustomerTag,
 removeCustomerTag,
 deleteLead,
 updateAction,
 deleteAction,
 updateCommunication,
 deleteCommunication,
 fetchSalespersons,
 fetchClinics
} from"@/store/slices/crmSlice";
import { openDialer } from"@/store/slices/dialerSlice";
import { AuthState } from"@/store/slices/authSlice";
import { CRMBookingModal } from '@/components/crm/CRMBookingModal';
import toast from 'react-hot-toast';
import {
 CALL_OUTCOMES,
 KEEP_TASK_OPEN_OUTCOMES,
 formatAthens,
 formatAthensDayMonth,
 nextWorkingDay0800,
 todayNextHour,
} from '@/constants/callOutcomes';
import { updateAppointmentStatus, completeAppointment } from"@/store/slices/bookingSlice";
import { ActionForm } from '@/components/organisms/ActionForm/ActionForm';
import { StaffDiary } from '@/components/organisms/StaffDiary/StaffDiary';
import api from '@/services/api';
import { useLanguage } from '@/hooks/useLanguage';

interface OneCustomerDetailProps {
 SelectedCustomer?: Customer | Lead;
 customerId?: string;
 isLoading?: boolean;
 error?: string | null;
}

// --- Dialer Component ---
const DialerModal = ({
 isOpen,
 onClose,
 customerName,
 phoneNumber,
 onCallEnded,
 onSkipToResult,
}: {
 isOpen: boolean;
 onClose: () => void;
 customerName: string;
 phoneNumber: string;
 onCallEnded: (duration: number) => void;
 onSkipToResult?: () => void;
}) => {
 const [callStatus, setCallStatus] = useState<'confirm' | 'dialing' | 'connected' | 'ended'>('confirm');
 const [duration, setDuration] = useState(0);

 useEffect(() => {
 if (isOpen) {
 setCallStatus('confirm');
 setDuration(0);
 }
 }, [isOpen]);

 useEffect(() => {
 let timer: NodeJS.Timeout;
 if (callStatus === 'dialing') {
 timer = setTimeout(() => {
 setCallStatus('connected');
 }, 1500);
 }
 return () => clearTimeout(timer);
 }, [callStatus]);

 useEffect(() => {
 let timer: NodeJS.Timeout;
 if (callStatus === 'connected') {
 timer = setInterval(() => {
 setDuration(prev => prev + 1);
 }, 1000);
 }
 return () => clearInterval(timer);
 }, [callStatus]);

 const formatDuration = (seconds: number) => {
 const mins = Math.floor(seconds / 60);
 const secs = seconds % 60;
 return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
 };

 const handleEndCall = () => {
 setCallStatus('ended');
 setTimeout(() => {
 onCallEnded(duration);
 }, 600);
 };

 if (!isOpen) return null;

 return (
 <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200 p-4">
 <div className="bg-gradient-to-br from-gray-900 to-gray-800 text-white w-full max-w-sm rounded-[32px] shadow-2xl overflow-hidden border border-gray-700 relative">
 {/* Decorative blobs */}
 <div className="absolute top-0 left-0 w-32 h-32 bg-blue-500/20 rounded-full blur-3xl -ml-10 -mt-10" />
 <div className="absolute bottom-0 right-0 w-32 h-32 bg-purple-500/20 rounded-full blur-3xl -mr-10 -mb-10" />

 <div className="relative z-10 flex flex-col h-[500px]">
 {/* Header */}
 <div className="p-6 flex justify-between items-center">
 <div className="text-xs font-bold tracking-widest text-gray-400 uppercase">VoIP Dialer</div>
 <button onClick={onClose} className="text-gray-400 hover:text-white p-1 rounded-full">
   <X className="w-4 h-4" />
 </button>
 </div>

 {/* Caller Info */}
 <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
 <div className="relative">
 <div className="w-24 h-24 rounded-full bg-gradient-to-br from-gray-700 to-gray-600 flex items-center justify-center shadow-inner border border-gray-600 text-2xl font-bold text-gray-300">
 {customerName.split(' ').map(n => n[0]).join('').slice(0, 2)}
 </div>
 {callStatus === 'dialing' && (
 <div className="absolute inset-0 rounded-full border-2 border-white/20 animate-ping" />
 )}
 </div>

 <div className="space-y-2">
 <h3 className="text-xl font-bold tracking-tight">{customerName}</h3>
 <p className="text-lg text-gray-400 font-mono tracking-wider">{phoneNumber}</p>
 </div>

 <div className="space-y-1">
 <div className={`text-sm font-bold uppercase tracking-widest px-3 py-1 rounded-full inline-block
 ${callStatus === 'confirm' ? 'bg-blue-500/20 text-blue-300' :
 callStatus === 'dialing' ? 'bg-yellow-500/20 text-yellow-400' :
 callStatus === 'connected' ? 'bg-red-500/10 text-red-500 border border-red-500/20 shadow-[0_0_15px_rgba(239,68,68,0.2)]' : 'bg-red-500/20 text-red-400'}`}>
 {callStatus === 'confirm' ? 'Ready to Call' :
 callStatus === 'dialing' ? 'Dialing...' :
 callStatus === 'connected' ? (
 <div className="flex items-center gap-2">
 <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
 <span>REC {formatDuration(duration)}</span>
 </div>
 ) : 'Call Ended'}
 </div>
 </div>
 </div>

 {/* Controls */}
 <div className="p-6 pb-8 flex flex-col items-center gap-3">
 {callStatus === 'confirm' ? (
   <>
     <div className="flex items-center gap-3 w-full">
       <Button
         onClick={() => setCallStatus('dialing')}
         className="flex-1 h-12 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2"
       >
         <PhoneCall className="w-4 h-4" /> Call Now
       </Button>
       <Button
         variant="ghost"
         onClick={onClose}
         className="h-12 px-4 rounded-2xl bg-gray-700/60 hover:bg-gray-700 text-gray-200 font-bold text-xs"
       >
         Cancel
       </Button>
     </div>
     {onSkipToResult && (
       <button
         type="button"
         onClick={onSkipToResult}
         className="w-full py-2.5 text-xs font-bold text-blue-300 hover:text-white underline underline-offset-4 transition-colors"
       >
         Skip to Result (Log without calling) →
       </button>
     )}
   </>
 ) : (
   <div className="flex justify-center items-center gap-6">
     <Button
       onClick={handleEndCall}
       className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/40 border-4 border-gray-800 flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
     >
       <Phone className="w-8 h-8 fill-current rotate-[135deg]" />
     </Button>
     {onSkipToResult && (
       <button
         type="button"
         onClick={onSkipToResult}
         className="text-xs font-bold text-gray-300 hover:text-white underline"
       >
         Skip to Result
       </button>
     )}
   </div>
 )}
 </div>
 </div>
 </div>
 </div>
 );
};

export const OneCustomerDetail: React.FC<OneCustomerDetailProps> = ({
 SelectedCustomer,
 customerId,
 isLoading,
 error
}) => {
 const dispatch = useDispatch<AppDispatch>();
 const crmState = useSelector((state: RootState) => state.crm);
 const { customerRecord, leads } = crmState;
 const { user } = useSelector((state: RootState) => state.auth as AuthState);
 const { isGreek } = useLanguage();
 const t = (el: string, en: string) => (isGreek ? el : en);
 // Display-only label for the contact source (the stored value is not changed)
 const sourceLabel = (source?: string) => {
   const raw = source || 'Manual Entry';
   return isGreek && /^manual([ _-]?entry)?$/i.test(raw.trim()) ? 'Χειροκίνητη καταχώρηση' : raw;
 };

 // Dynamic derivation of the customer object
 // Priority: Updated Prop from Redux > Prop > Nested User in Record > The Record itself
 const updatedSelectedCustomer = SelectedCustomer ? leads.find(l => l.id === SelectedCustomer.id) || SelectedCustomer : null;
 const customer = updatedSelectedCustomer || (customerRecord?.record?.customer as any) || (customerRecord?.record as any);

 // The ID to use for CRM updates (Must be the Lead/User ID, not the Record ID)
 const effectiveId = SelectedCustomer?.id || (customerRecord?.record?.customerId) || (customerRecord?.record?.id) || customerId;

 const firstName = customer?.firstName || (customerRecord?.record?.customer as any)?.firstName || (customerRecord?.record as any)?.firstName || "";
 const lastName = customer?.lastName || (customerRecord?.record?.customer as any)?.lastName || (customerRecord?.record as any)?.lastName || "";
 const fullName = `${firstName} ${lastName}`.trim();
 const email = customer?.email || (customerRecord?.record?.customer as any)?.email || (customerRecord?.record as any)?.email || "";
 const phone = customer?.phone || (customerRecord?.record?.customer as any)?.phone || (customerRecord?.record as any)?.phone || "";
 const emailBounced = Boolean(
   (customer as any)?.emailBounced || (customerRecord?.record as any)?.customer?.emailBounced
 );
 const emailBouncedAt =
   (customer as any)?.emailBouncedAt || (customerRecord?.record as any)?.customer?.emailBouncedAt || null;
 const emailBounceReason =
   (customer as any)?.emailBounceReason || (customerRecord?.record as any)?.customer?.emailBounceReason || null;
 const emailBounceType =
   (customer as any)?.emailBounceType || (customerRecord?.record as any)?.customer?.emailBounceType || null;
 const bounceUserId =
   ((customerRecord?.record as any)?.customer?.role && (customerRecord?.record as any)?.customer?.role !== 'lead'
     ? (customerRecord?.record as any)?.customer?.id
     : null) ||
   ((customer as any)?.role && (customer as any)?.role !== 'lead' ? customer.id : null) ||
   (customerRecord?.record as any)?.metadata?.convertedToUserId ||
   (customerRecord?.record as any)?.metadata?.convertedToCustomerId ||
   null;
 const [isClearingBounce, setIsClearingBounce] = useState(false);

 // Status can be in Lead record, on the Customer profile, or in customerStatus (synthetic lead record)
 // customerStatus is what the backend maps from lead.status in the synthetic lead record response
 const derivedStatus = customer?.status ||
 (customerRecord?.record as any)?.customerStatus ||
 (customerRecord as any)?.summary?.status ||
 'new';

 // State for Workflow
 const [workflowStep, setWorkflowStep] = useState<1 | 2 | 3 | 4>(1);
 const [interactionType, setInteractionType] = useState<'call' | 'meeting' | 'email'>('call');
 const [interactionOutcome, setInteractionOutcome] = useState<string>("");
 const [interactionNotes, setInteractionNotes] = useState("");
 const [selectedTags, setSelectedTags] = useState<string[]>([]);
 const [tagInput, setTagInput] = useState("");
 const [autoTask, setAutoTask] = useState<{ title: string; date: string; type: string } | null>(null);

 // Dialer State
 const [showDialer, setShowDialer] = useState(false);
 const [callDuration, setCallDuration] = useState(0);

 // Dynamic Workflow State
 const [outcomeStep, setOutcomeStep] = useState<'interested' | 'callback' | 'wrong_number' | null>(null);
 const [, setInterestedData] = useState({ date: '', services: [] as string[] });
 const [callbackDate, setCallbackDate] = useState('');
 const [wrongNumberRemakes, setWrongNumberRemakes] = useState(''); //"Remakes" as per user request (Remarks)

 const isConverted = customer?.status === 'converted' || (customer as any)?.role === 'customer' || (customer as any)?.role === 'client';
 const summary = customerRecord as CustomerSummary | null;
 // Status shown on the profile follows the appointments: a completed visit means "Converted",
 // a booked (pending / confirmed) appointment means "Appointment booked".
 const profileStatus = (() => {
  const base = String(derivedStatus || 'new').toLowerCase();
  if (['lost', 'wrong_number', 'merged'].includes(base)) return base;
  const statuses = (summary?.appointments || []).map((a: any) => String(a.status || '').toUpperCase());
  if (base === 'converted' || statuses.some(st => st === 'COMPLETED' || st === 'EXECUTED')) return 'converted';
  if (statuses.some(st => ['PENDING', 'PENDING_PAYMENT', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS'].includes(st))) return 'appointment_scheduled';
  return base;
 })();
 const pendingTask = summary?.actions?.find(a => a.status === 'pending');
 const openCallTask = [...(summary?.actions || [])]
 .filter(a => (a.status === 'pending' || a.status === 'in_progress') && a.actionType !== 'confirmation_call_reminder')
 .sort((a, b) => new Date(a.dueDate || 0).getTime() - new Date(b.dueDate || 0).getTime())[0];
 const isBlocked = !isConverted && customer?.status !== 'lost' && !pendingTask;

 const [showBookingModal, setShowBookingModal] = useState(false);
 const [activeTab, setActiveTab] = useState("overview");

 const [showTaskModal, setShowTaskModal] = useState(false);
 const [showTagModal, setShowTagModal] = useState(false);
 const [quickTagInput, setQuickTagInput] = useState("");
 const [pendingTaskId, setPendingTaskId] = useState<string | undefined>(undefined);

 // --- New Action Modals ---
 const [showPhoneCallModal, setShowPhoneCallModal] = useState(false);
 const [phoneCallNotes, setPhoneCallNotes] = useState("");

  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailNotes, setEmailNotes] = useState("");
  const [emailDate, setEmailDate] = useState(new Date().toISOString().substring(0, 16));

  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteContent, setNoteContent] = useState("");

 const [showDiaryModal, setShowDiaryModal] = useState(false);
 const [editingLogId, setEditingLogId] = useState<string | null>(null);

 const [isPaymentPrompt, setIsPaymentPrompt] = useState(false);
 const [paymentAmt, setPaymentAmt] = useState("");
 const [paymentMethod, setPaymentMethod] = useState("cash");
 const [pendingAptId, setPendingAptId] = useState<string | null>(null);
 const [pendingAptObj, setPendingAptObj] = useState<any>(null);

 const [isEditingClinics, setIsEditingClinics] = useState(false);
 const [isEditingOwners, setIsEditingOwners] = useState(false);
 const [isEditingCore, setIsEditingCore] = useState(false);
 const [editedProperties, setEditedProperties] = useState<any>({});
 const [selectedAppointmentForEdit, setSelectedAppointmentForEdit] = useState<any>(null);
 const [callSearchTerm, setCallSearchTerm] = useState('');
 const [timelineFilter, setTimelineFilter] = useState('all');

 // HubSpot Data State
 const [hubspotData, setHubspotData] = useState<any>(null);
 const [, setHubspotLoading] = useState(false);
 const [, setHubspotError] = useState<string | null>(null);

 const isAdmin = user?.role === 'admin' || user?.role === 'SUPER_ADMIN' || user?.role === 'manager';

 // After "Lost": open tasks are NOT closed automatically, the user is warned instead
 const warnOpenTasks = (lostLead: any) => {
 const open = Number(lostLead?.openTasksCount || 0);
 if (open > 0) {
 toast(`This contact has ${open} open task${open === 1 ? '' : 's'}. Close or reassign them if they are no longer needed.`, { icon: '⚠️', duration: 6000 });
 }
 };
 const canSeeFinancials = ['admin', 'SUPER_ADMIN', 'doctor', 'ADMIN', 'DOCTOR', 'manager'].includes(user?.role);

 useEffect(() => {
 // Don't reseed while the user is actively editing — a background refetch of the customer
 // record would otherwise wipe out their in-progress edits.
 if (customer && !isEditingCore) {
 setEditedProperties({
 firstName: customer.firstName,
 lastName: customer.lastName,
 email: customer.email,
 phone: customer.phone,
 lastMetaFormName: (customer as any).lastMetaFormName,
 facebookAdName: (customer as any).facebookAdName,
 lastMetaFormSubmittedAt: (customer as any).lastMetaFormSubmittedAt,
 estimatedValue: customer.estimatedValue
 });
 }
 }, [customer, isEditingCore]);

 // Opens the "About this contact" fields for editing (profile "Edit" button and the card's own Edit link).
 const startEditCore = () => {
 setEditedProperties({
 firstName: customer.firstName,
 lastName: customer.lastName,
 phone: customer.phone,
 email: customer.email || '',
 metadata: { ...customer.metadata }
 });
 setIsEditingCore(true);
 };

 const handleSaveCoreProperties = async () => {
 try {
 // An empty email box means "leave the email as it is", never "send an empty address"
 const updates: any = { ...editedProperties };
 if (!String(updates.email || '').trim()) delete updates.email;
 else updates.email = String(updates.email).trim();
 await dispatch(updateLead({ id: effectiveId, updates })).unwrap();
 dispatch(fetchCustomerRecord({ customerId: effectiveId, salespersonId: user?.id }));
 setIsEditingCore(false);
 toast.success(t('Οι αλλαγές αποθηκεύτηκαν', 'Changes saved'));
 } catch (e: any) {
 const reason = e?.message && !/status code/i.test(e.message) ? e.message : '';
 toast.error(reason || t('Η αποθήκευση απέτυχε', 'Failed to update properties'));
 }
 };

 const handleClearEmailBounce = async () => {
 if (!bounceUserId) {
   toast.error("Please update the email address to clear bounce status.");
   return;
 }
 setIsClearingBounce(true);
 try {
   await api.post(`/notifications/bounces/clear/${bounceUserId}`);
   toast.success("Email bounce flag cleared. Emails can resume to this address.");
   dispatch(fetchCustomerRecord({ customerId: effectiveId, salespersonId: user?.id }));
 } catch (e: any) {
   toast.error(e?.response?.data?.message || "Failed to clear email bounce");
 } finally {
   setIsClearingBounce(false);
 }
 };

 useEffect(() => {
 const idToFetch = SelectedCustomer?.id || customerId;
 if (idToFetch) {
 dispatch(fetchCustomerRecord({
 customerId: idToFetch,
 salespersonId: user?.id
 }));
 }
 dispatch(fetchSalespersons());
 dispatch(fetchClinics());
 }, [SelectedCustomer, customerId, dispatch, user]);

 const fetchHubSpotData = async () => {
    const emailToUse = email || customer?.email;
    const phoneToUse = phone || customer?.phone;
    if (!emailToUse && !phoneToUse) return;
    setHubspotLoading(true);
    setHubspotError(null);
    try {
      const res = await api.get('/hubspot/contact-overview', {
        params: { email: emailToUse, phone: phoneToUse }
      });
      if (res.data?.data) {
        setHubspotData(res.data.data);
      } else {
        setHubspotData(null);
        setHubspotError('No HubSpot data found for this contact');
      }
    } catch (err: any) {
      setHubspotError(err.response?.data?.message || 'Failed to fetch HubSpot data');
    } finally {
      setHubspotLoading(false);
    }
  };

  // Re-fetch HubSpot data whenever the effective customer changes (including after page refresh)
  useEffect(() => {
    if (email || phone) {
      fetchHubSpotData();
    }
  }, [email, phone, effectiveId]);

 if (isLoading && !customer) {
 return (
 <div className="flex flex-col items-center justify-center py-20 animate-in fade-in duration-500">
 <div className="w-12 h-12 border-4 border-slate-200 border-t-blue-600 rounded-full animate-spin mb-4" />
 <p className="text-slate-500 font-bold text-sm tracking-tight">Initializing premium detail view...</p>
 </div>
 );
 }

 if (error && !customer) {
 return (
 <div className="p-8 text-center bg-red-50 border border-red-100 rounded-2xl mx-auto max-w-md my-20">
 <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
 <h3 className="text-red-800 font-bold mb-1">Load Error</h3>
 <p className="text-red-600/70 text-sm font-medium">{error}</p>
 <Button onClick={() => {
 const idToFetch = SelectedCustomer?.id || customerId;
 if (idToFetch) {
 dispatch(fetchCustomerRecord({ customerId: idToFetch, salespersonId: user?.id }));
 }
 }} variant="outline" className="mt-4 border-red-200 text-red-700 bg-white">Retry</Button>
 </div>
 );
 }

 if (!customer) {
 return (
 <div className="flex flex-col items-center justify-center py-20 text-slate-400">
 <Users className="w-12 h-12 mb-4 opacity-20" />
 <p className="font-bold text-sm">Customer Record Not Found</p>
 <Button variant="ghost" className="mt-2 text-blue-600 font-bold text-xs" onClick={() => window.history.back()}>Go Back</Button>
 </div>
 );
 }

 // --- UI/UX Helpers ---

 // Helper to get initials
 const getInitials = (first: string, last: string) => {
 return (first?.[0] || '') + (last?.[0] || '');
 };

 const handleDirectAddTag = async () => {
 if (!quickTagInput.trim()) return;
 try {
 await dispatch(addCustomerTag({ customerId: customer.id, tagId: quickTagInput.trim() }) as any).unwrap();
 setQuickTagInput("");
 setShowTagModal(false);
 dispatch(fetchCustomerRecord({ customerId: customer.id, salespersonId: user?.id }));
 } catch (error) {
 console.error("Failed to add tag", error);
 toast.error("Failed to add tag.");
 }
 };

 // --- Workflow Handlers ---

 const handleSavePhoneCallNotes = async () => {
 if (!phoneCallNotes.trim()) return;
 try {
 const isLegacyId = editingLogId?.startsWith('lead-log-');

 if (editingLogId && !isLegacyId) {
 await dispatch(updateCommunication({
 id: editingLogId,
 updates: { notes: phoneCallNotes }
 })).unwrap();
 } else {
 await dispatch(logCommunication({
 customerId: customer.id,
 salespersonId: user?.id,
 type: 'call',
 status: 'completed',
 notes: phoneCallNotes,
 direction: 'outgoing',
 metadata: { 
 clickOnly: true,
 wasLegacyEdit: isLegacyId ? true : undefined,
 originalLegacyId: isLegacyId ? editingLogId : undefined
 }
 })).unwrap();

 // Rule: Update Last Contacted At
 await dispatch(updateLead({
 id: customer.id,
 updates: { lastContactedAt: new Date().toISOString() }
 })).unwrap();
 }
 setPhoneCallNotes("");
 setEditingLogId(null);
 setShowPhoneCallModal(false);
 dispatch(fetchCustomerRecord({ customerId: customer.id, salespersonId: user?.id }));
 } catch (error) {
 console.error("Failed to save phone call note", error);
 toast.error("Failed to save phone call note.");
 }
 };

 const handleSaveEmailLog = async () => {
 if (!emailNotes.trim()) return;
 try {
 const isLegacyId = editingLogId?.startsWith('lead-log-');

 if (editingLogId && !isLegacyId) {
 await dispatch(updateCommunication({
 id: editingLogId,
 updates: { notes: emailNotes }
 })).unwrap();
 } else {
 await dispatch(logCommunication({
 customerId: customer.id,
 salespersonId: user?.id,
 type: 'email',
 status: 'completed',
 notes: emailNotes,
 direction: 'outgoing',
 metadata: {
 wasLegacyEdit: isLegacyId ? true : undefined,
 originalLegacyId: isLegacyId ? editingLogId : undefined
 }
 })).unwrap();

 // Rule: Update Last Contacted At
 await dispatch(updateLead({
 id: customer.id,
 updates: { lastContactedAt: new Date().toISOString() }
 })).unwrap();
 }

 setEmailNotes("");
 setEditingLogId(null);
 setShowEmailModal(false);
 dispatch(fetchCustomerRecord({ customerId: customer.id, salespersonId: user?.id }));
 } catch (error) {
 console.error("Failed to log email", error);
 toast.error("Failed to save.");
 }
 };

  const handleSaveNote = async () => {
  if (!noteContent.trim()) return;
  try {
  const isLegacyId = editingLogId?.startsWith('lead-log-');

  if (editingLogId && !isLegacyId) {
  await dispatch(updateCommunication({
  id: editingLogId,
  updates: { notes: noteContent }
  })).unwrap();
  } else {
  await dispatch(logCommunication({
  customerId: customer.id,
  salespersonId: user?.id,
  type: 'note',
  status: 'completed',
  notes: noteContent,
  direction: 'outgoing',
  metadata: {
  wasLegacyEdit: isLegacyId ? true : undefined,
  originalLegacyId: isLegacyId ? editingLogId : undefined
  }
  })).unwrap();
  }

  setNoteContent("");
  setEditingLogId(null);
  setShowNoteModal(false);
  dispatch(fetchCustomerRecord({ customerId: customer.id, salespersonId: user?.id }));
  } catch (error) {
  console.error("Failed to save note", error);
  toast.error("Failed to save.");
  }
  };

  const handleStartInteraction = (type: 'call' | 'meeting' | 'email') => {
 setInteractionType(type);
 if (type === 'call') {
 setShowDialer(true);
 } else {
 setWorkflowStep(2);
 }
 };

 const handleCallEnded = (duration: number) => {
 setShowDialer(false);
 setCallDuration(duration);

 // Auto-advance workflow after call
 setWorkflowStep(2); // Go to Result step
 // Duration is saved with the call log; the note box stays empty
 };

  const handleSelectOutcome = (outcome: string) => {
    setInteractionOutcome(outcome);
  };

  const proceedFromStep2 = () => {
    if (!interactionOutcome) return;
    const outcome = interactionOutcome;
    
    // Reset dynamic state
    setOutcomeStep(null);
    setInterestedData({ date: '', services: [] });
    setCallbackDate('');
    setWrongNumberRemakes('');
    
    // Same outcomes as Process Task. No automatic task is created here: a call moves the
    // contact's open task (or creates one) to the next call date chosen in step 4.
    if (outcome === 'not_interested' || outcome === 'wrong_number') {
      setAutoTask(null);
      setWorkflowStep(3);
    } else if (outcome === 'appointment_booked') {
      // The booking creates its own confirmation-call task
      setShowBookingModal(true);
      setAutoTask(null);
      setWorkflowStep(4);
    } else if (outcome === 'call_later') {
      setOutcomeStep('callback'); // optional exact time in step 3, defaults to today
      setAutoTask({ title: 'Επανάκληση', date: todayNextHour(), type: 'call' });
      setWorkflowStep(3);
    } else if (outcome === 'interested') {
      setOutcomeStep('interested');
      setAutoTask({ title: 'Επόμενη κλήση (ενδιαφέρεται)', date: nextWorkingDay0800(), type: 'call' });
      setWorkflowStep(3);
    } else {
      // no_answer
      setAutoTask({ title: 'Νέα κλήση (δεν απάντησε)', date: nextWorkingDay0800(), type: 'call' });
      setWorkflowStep(3);
    }
  };

 const handleAddTag = () => {
 if (tagInput.trim()) {
 if (!selectedTags.includes(tagInput.trim())) {
 setSelectedTags([...selectedTags, tagInput.trim()]);
 }
 setTagInput("");
 }
 };

 const resetWorkflow = () => {
 setWorkflowStep(1);
 setInteractionOutcome("");
 setInteractionNotes("");
 setSelectedTags([]);
 setAutoTask(null);
 setOutcomeStep(null);
 setInterestedData({ date: '', services: [] });
 setCallbackDate('');
 setWrongNumberRemakes('');
 };

 const handleCompleteWorkflow = async () => {
 if (!user?.id) return;

 const provinceTag = selectedTags.find(t => t.toLowerCase().startsWith('province:'));
 const keepOpen = KEEP_TASK_OPEN_OUTCOMES.includes(interactionOutcome);
 const nextCall = keepOpen && autoTask?.date ? new Date(autoTask.date) : null;
 if (keepOpen && (!nextCall || isNaN(nextCall.getTime()))) {
 toast.error('Ορίστε ημερομηνία και ώρα επόμενης κλήσης.');
 return;
 }

 // Compile notes (no "Invalid Date": the callback time is the task date)
 const noteText = interactionNotes.trim();
 let finalNotes = noteText;
 if (interactionOutcome === 'call_later' && nextCall) {
 finalNotes = `[Call back: ${formatAthensDayMonth(nextCall)} ${formatAthens(nextCall).split(' ')[1] || ''}]\n${finalNotes}`.trim();
 } else if (nextCall) {
 finalNotes = `[Επόμενη κλήση: ${formatAthens(nextCall)}]\n${finalNotes}`.trim();
 }
 if (outcomeStep === 'wrong_number' || interactionOutcome === 'wrong_number') {
 finalNotes = `[Wrong Number]${wrongNumberRemakes ? `\nRemarks: ${wrongNumberRemakes}` : ''}\n${finalNotes}`.trim();
 }

 try {
 // Province Routing (placeholder/logging)
 if (provinceTag) {
 finalNotes = `[ROUTING TAG: ${provinceTag}]\n${finalNotes}`;
 }

 await dispatch(logCommunication({
 customerId: customer.id,
 salespersonId: user?.id,
 type: interactionType,
 direction: 'outgoing',
 status: 'completed',
 notes: finalNotes,
 durationSeconds: callDuration,
 metadata: {
 clickOnly: true,
 outcome: interactionOutcome,
 tags: selectedTags,
 originalTaskId: openCallTask?.id,
 // Do not fabricate a recording URL — there is no real recording, and a fake link
 // would render as a playable recording downstream.
 }
 })).unwrap();

 // Rule: Update Last Contacted At (Internal Rule: call, email, viber, notes as contact attempts)
 const isContactAttempt = interactionType === 'call' || interactionType === 'email' || finalNotes.toLowerCase().includes('viber') || finalNotes.toLowerCase().includes('whatsapp');
 if (isContactAttempt) {
 await dispatch(updateLead({
 id: customer.id,
 updates: { lastContactedAt: new Date().toISOString() }
 })).unwrap();
 }

 const callNote = { note: noteText || finalNotes, outcome: interactionOutcome, nextGoal: autoTask?.title || undefined };

 if (keepOpen && nextCall) {
 if (openCallTask) {
 // Move the SAME task to the next call
 await dispatch(updateAction({
 id: openCallTask.id,
 updates: {
 status: 'pending',
 dueDate: nextCall.toISOString(),
 reminderDate: nextCall.toISOString(),
 metadata: { ...(openCallTask.metadata || {}), callOutcome: interactionOutcome },
 callNote,
 } as any
 })).unwrap();
 } else {
 // No open task yet: create one, owned by the contact's salesperson
 const ownerId = (customer as any)?.assignedSalesId
 || (customerRecord?.record as any)?.assignedSalespersonId
 || user?.id;
 await dispatch(createAction({
 customerId: customer.id,
 salespersonId: ownerId || undefined,
 actionType: (autoTask?.type || 'call') as any,
 title: [autoTask?.title?.trim() || 'Επόμενη κλήση', fullName].filter(Boolean).join(' - '),
 description: finalNotes,
 status: 'pending',
 dueDate: nextCall.toISOString(),
 reminderDate: nextCall.toISOString(),
 priority: 'high',
 metadata: {
 callOutcome: interactionOutcome,
 callNotes: [{ at: new Date().toISOString(), by: user?.id, outcome: interactionOutcome, note: noteText, nextCallAt: nextCall.toISOString() }],
 },
 } as any)).unwrap();
 }
 } else if (openCallTask) {
 // Appointment booked / not interested / wrong number: the call task closes.
 // (The server closes the contact's other open call tasks and sets the lead status:
 // "Appointment booked" on booking, "Wrong number" on a wrong number.)
 await dispatch(updateAction({
 id: openCallTask.id,
 updates: {
 status: 'completed',
 metadata: { ...(openCallTask.metadata || {}), callOutcome: interactionOutcome },
 callNote,
 } as any
 })).unwrap();
 }

 resetWorkflow();

 dispatch(fetchCustomerRecord({
 customerId: customer.id,
 salespersonId: user?.id
 }));

 } catch (error: any) {
 console.error("Workflow failed", error);
 if (error.response?.data) {
 console.error("Workflow error details:", error.response.data);
 }
 toast.error(`Failed: ${error.message ||"Unknown error"}`);
 }
 };

 const handleUpdateAppointmentStatus = async (id: string, status: string, aptObj?: any) => {
 if (status === 'COMPLETED' || status === 'completed') {
 if (aptObj?.startTime && new Date(aptObj.startTime).getTime() > Date.now()) {
 toast.error('An appointment can be completed only from its start time.');
 return;
 }
 setPendingAptId(id);
 setPendingAptObj(aptObj);
 // Checkout starts at the treatment price (open balance), never at €0.
 const price = Number(aptObj?.totalAmount || 0) || Number(aptObj?.service?.price || aptObj?.price || 0);
 const paid = Number(aptObj?.amountPaid || 0);
 const due = Math.max(0, price - paid);
 setPaymentAmt(String(due > 0 ? due : price));
 setIsPaymentPrompt(true);
 return;
 }

 if (!(await confirmDialog(`Mark this appointment as ${status.toLowerCase()}?`))) return;
 try {
 await dispatch(updateAppointmentStatus({ id, status })).unwrap();
 dispatch(fetchCustomerRecord({ customerId: effectiveId, salespersonId: user?.id }));
 } catch (error) {
 console.error("Failed to update appointment status", error);
 toast.error("Failed to update appointment status.");
 }
 };

 const handleCompletePayment = async () => {
 if (!pendingAptId) return;
 try {
 const amountValue = parseFloat(paymentAmt) || 0;
 const completionReport = {
 patientCame: true,
 servicePerformed: true,
 notes: `Completed from CRM Detail view. Amount: ${paymentAmt} via ${paymentMethod}`
 };

 await dispatch(completeAppointment({
 id: pendingAptId,
 data: {
 amountPaid: amountValue,
 amountReceivedNow: amountValue,
 paymentMethod: paymentMethod,
 serviceExecuted: true,
 treatmentDetails: completionReport
 }
 })).unwrap();

 // No automatic follow-up task here: the only automatic task is the confirmation call.

 setIsPaymentPrompt(false);
 setPaymentAmt("");
 setPendingAptId(null);
 setPendingAptObj(null);
 dispatch(fetchCustomerRecord({ customerId: effectiveId, salespersonId: user?.id }));

 toast.success("Appointment completed and payment recorded.");
 } catch (error) {
 console.error("Completion failed", error);
 toast.error("Finalization failed. Ensure amount is valid.");
 }
 };

 const renderInteractionFlow = () => (
 <Card className="border-none shadow-sm bg-white rounded-lg overflow-hidden border border-slate-200 relative group">
 <CardHeader className="pb-2 pt-4 px-5 bg-slate-50 border-b border-slate-100">
 <CardTitle className="flex justify-between items-center">
 <div className="space-y-0.5">
 <span className="flex items-center gap-2 text-slate-700 font-bold text-base tracking-tight">
 <Activity className="w-4 h-4 text-blue-500" />
 {t('Καταγραφή επικοινωνίας', 'Log Interaction')}
 </span>
 <p className="text-[10px] font-medium text-slate-400 block">{t('Καταγράψτε την επικοινωνία με τον πελάτη', 'Record customer communication')}</p>
 </div>
 {workflowStep > 1 && (
 <Button
 variant="ghost"
 size="sm"
 onClick={resetWorkflow}
 className="bg-slate-100 hover:bg-slate-200 text-slate-500 rounded-md px-3 h-8 font-bold transition-all text-[10px]"
 >
 <X className="w-3 h-3 mr-1.5" /> {t('Επαναφορά', 'Reset')}
 </Button>
 )}
 </CardTitle>
 </CardHeader>
 <CardContent className="space-y-3 px-5 pb-5">
 {/* Premium Stepper */}
 <div className="flex items-center justify-between mb-6 px-4 relative">
 <div className="absolute top-4 left-10 right-10 h-[1.5px] bg-slate-100 -z-0 rounded-full" />
 {[1, 2, 3, 4].map((step) => (
 <div key={step} className="flex flex-col items-center gap-2 bg-white px-1.5 z-10 transition-all duration-500">
 <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold transition-all duration-700 border shadow-md ${step < workflowStep ? 'bg-emerald-500 text-white border-emerald-500 scale-90 opacity-40' :
 step === workflowStep ? 'bg-slate-900 text-white border-slate-900 shadow-slate-900/10 ring-4 ring-slate-900/5' :
 'bg-white text-slate-300 border-slate-200'
 }`}>
 {step < workflowStep ? <Check className="w-4 h-4" strokeWidth={3} /> : step}
 </div>
 <span className={`text-[10px] font-bold transition-all duration-500 ${step === workflowStep ? 'text-slate-900' : 'text-slate-300'
 }`}>
 {(isGreek ? ['Έναρξη', 'Αποτέλεσμα', 'Ενδιαφέρον', 'Τέλος'] : ['Start', 'Result', 'Focus', 'Done'])[step - 1]}
 </span>
 </div>
 ))}
 </div>

 {/* Step Content Container */}
 <div className="min-h-[140px] flex flex-col justify-center">
 {workflowStep === 1 && (
 <div className="animate-in fade-in duration-500 space-y-2.5">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
 <button
 type="button"
 className="w-full h-20 flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-slate-200 bg-slate-50/50 hover:bg-white hover:border-blue-300 transition-all rounded-lg group"
 onClick={() => handleStartInteraction('call')}
 >
 <div className="p-2 bg-white text-blue-600 rounded-lg shadow-sm border border-slate-100 group-hover:scale-105 transition-transform duration-300">
 <PhoneCall className="w-4 h-4" />
 </div>
 <div className="text-center">
 <span className="font-bold text-slate-700 text-xs block">{t('Έναρξη επικοινωνίας (Κλήση)', 'Start Interaction (Call)')}</span>
 <span className="text-[10px] text-slate-400 font-medium">{t('Άνοιγμα τηλεφωνικής κλήσης με επιβεβαίωση', 'Open dialer with confirmation')}</span>
 </div>
 </button>
 <button
 type="button"
 className="w-full h-20 flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-slate-200 bg-slate-50/50 hover:bg-white hover:border-emerald-300 transition-all rounded-lg group"
 onClick={() => {
   setInteractionType('call');
   setCallDuration(0);
   setWorkflowStep(2);
 }}
 >
 <div className="p-2 bg-white text-emerald-600 rounded-lg shadow-sm border border-slate-100 group-hover:scale-105 transition-transform duration-300">
 <ClipboardCheck className="w-4 h-4" />
 </div>
 <div className="text-center">
 <span className="font-bold text-slate-700 text-xs block">{t('Απευθείας στο αποτέλεσμα', 'Skip to Result')}</span>
 <span className="text-[10px] text-slate-400 font-medium">{t('Καταγραφή αποτελέσματος χωρίς κλήση', 'Log outcome without calling')}</span>
 </div>
 </button>
 </div>
 </div>
 )}

 {workflowStep === 2 && (
 <div className="space-y-8 animate-in fade-in zoom-in-95 duration-500">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 {CALL_OUTCOMES.map(o => ({
 id: o.value,
 label: o.labelEl,
 sub: o.label,
 icon: ({ interested: Activity, call_later: Clock, no_answer: PhoneCall, not_interested: X, appointment_booked: Calendar, wrong_number: AlertCircle } as Record<string, any>)[o.value] || PhoneCall,
 })).map(opt => (
 <button
 key={opt.id}
 onClick={() => handleSelectOutcome(opt.id)}
 className={`flex items-center gap-3 p-3 bg-white hover:bg-slate-50 border rounded-lg transition-all duration-300 text-left shadow-sm group ${
 interactionOutcome === opt.id 
 ? 'border-blue-500 ring-2 ring-blue-500/20' 
 : 'border-slate-200'
 }`}
 >
 <div className={`p-2.5 rounded-lg border transition-colors ${
 interactionOutcome === opt.id 
 ? 'bg-blue-50 text-blue-600 border-blue-200'
 : 'bg-slate-50 text-slate-500 border-slate-100 group-hover:text-blue-600'
 }`}>
 <opt.icon className="w-5 h-5" />
 </div>
 <div>
 <span className="font-bold text-slate-800 block text-sm leading-tight transition-colors">{opt.label}</span>
 <span className="text-[10px] text-slate-400 font-medium">{opt.sub}</span>
 </div>
 </button>
 ))}
 </div>
 <div className="relative">
 <Textarea
 placeholder="Σημειώσεις κλήσης..."
 value={interactionNotes}
 onChange={(e) => setInteractionNotes(e.target.value)}
 className="bg-slate-50 border-slate-200 min-h-[120px] rounded-lg p-4 font-medium text-sm focus:bg-white transition-all shadow-sm"
 />
 </div>
 <Button 
 className="w-full h-11 bg-slate-900 text-white hover:bg-black rounded-lg font-bold text-sm transition-all shadow-md disabled:opacity-50 disabled:cursor-not-allowed" 
 onClick={proceedFromStep2}
 disabled={!interactionOutcome}
 >
 {t('Επόμενο βήμα', 'Next Step')} <ArrowRight className="w-4 h-4 ml-2" />
 </Button>
 </div>
 )}

 {workflowStep === 3 && (
 <div className="space-y-8 animate-in fade-in zoom-in-95 duration-500">
 {interactionOutcome === 'call_later' && (
 <div className="bg-blue-50/50 p-5 rounded-lg border border-blue-100">
 <label className="text-xs font-bold text-blue-800 block mb-3">Ώρα επανάκλησης (προαιρετικό, αλλιώς σήμερα)</label>
 <Input
 type="datetime-local"
 value={callbackDate}
 onChange={(e) => {
 setCallbackDate(e.target.value);
 setAutoTask(prev => ({ title: prev?.title || 'Επανάκληση', date: e.target.value || todayNextHour(), type: prev?.type || 'call' }));
 }}
 className="bg-white h-12 rounded-lg border-blue-200 text-sm font-bold px-4 shadow-sm"
 />
 </div>
 )}

 <div className="space-y-4">
 <div className="flex gap-2">
 <Input
 placeholder="Add tags (e.g. VIP, Interested)..."
 value={tagInput}
 onChange={(e) => setTagInput(e.target.value)}
 onKeyPress={(e) => e.key === 'Enter' && handleAddTag()}
 className="h-11 rounded-lg bg-slate-50 border-slate-200 font-medium px-4 text-sm shadow-sm"
 />
 <Button onClick={handleAddTag} className="h-11 px-4 bg-slate-800 hover:bg-slate-900 text-white rounded-lg shadow-sm">
 <Plus className="w-5 h-5" />
 </Button>
 </div>
 <div className="flex flex-wrap gap-2 min-h-[40px]">
 {selectedTags.map((tag, i) => (
 <Badge
 key={i}
 className="px-3 py-1 bg-indigo-50 border border-indigo-100 text-indigo-700 font-bold text-[10px] rounded-lg shadow-sm hover:bg-indigo-100 cursor-pointer transition-colors"
 onClick={() => setSelectedTags(selectedTags.filter(t => t !== tag))}
 >
 #{tag} <X className="w-3 h-3 ml-1.5 opacity-60" />
 </Badge>
 ))}
 {selectedTags.length === 0 && (
 <div className="text-slate-400 text-[11px] font-medium">No tags added</div>
 )}
 </div>
 </div>
 <Button className="w-full h-11 bg-slate-900 text-white hover:bg-black rounded-lg font-bold text-sm transition-all shadow-md" onClick={() => setWorkflowStep(4)}>
 {t('Επόμενο βήμα', 'Next Step')} <ArrowRight className="w-4 h-4 ml-2" />
 </Button>
 </div>
 )}

 {workflowStep === 4 && (
 <div className="animate-in fade-in zoom-in-95 duration-500">
 {interactionOutcome === 'wrong_number' || interactionOutcome === 'appointment_booked' ? (
 <div className="space-y-4">
 <p className="text-[11px] text-slate-500 font-medium text-center">
 {interactionOutcome === 'wrong_number' ? 'Λάθος αριθμός: χωρίς επόμενη κλήση.' : 'Το ραντεβού δημιουργεί αυτόματα την κλήση επιβεβαίωσης.'}
 </p>
 <div className="flex gap-2">
 <Button variant="ghost" onClick={() => setWorkflowStep(3)} className="h-11 flex-1 rounded-lg font-bold text-slate-400 hover:bg-slate-50 text-xs">Πίσω</Button>
 <Button onClick={handleCompleteWorkflow} className="h-11 flex-[2] bg-slate-900 text-white hover:bg-black rounded-lg font-bold text-sm shadow-md">Αποθήκευση</Button>
 </div>
 </div>
 ) : interactionOutcome === 'not_interested' ? (
 <div className="bg-slate-50 p-6 rounded-lg border border-slate-200 text-center space-y-4">
 <div className="w-12 h-12 bg-white rounded-lg flex items-center justify-center mx-auto text-slate-400 shadow-sm border border-slate-100">
 <Trash2 className="w-6 h-6" />
 </div>
 <div className="space-y-1">
 <h3 className="text-base font-bold text-slate-800">Archive Lead</h3>
 <p className="text-[11px] text-slate-500 font-medium">Please provide a reason for archiving</p>
 </div>
 <Textarea
 placeholder="Why is this conversion unlikely?"
 value={wrongNumberRemakes}
 onChange={(e) => setWrongNumberRemakes(e.target.value)}
 className="bg-white border-slate-200 h-24 rounded-lg p-3 text-sm font-medium shadow-sm"
 />
 <Button
 onClick={async () => {
 if (!wrongNumberRemakes) { toast.error("Reason required."); return; }
 // Lost with the reason saved; the open call tasks are closed when the outcome is saved
 await dispatch(updateLead({ id: customer.id, updates: { status: 'lost', lostReason: wrongNumberRemakes } as any })).unwrap().catch(() => null);
 handleCompleteWorkflow();
 }}
 className="w-full bg-slate-900 hover:bg-black text-white h-11 rounded-lg font-bold text-sm shadow-sm transition-all"
 >
 Confirm Archive
 </Button>
 </div>
 ) : (
 <div className="space-y-4">
 <div className="text-center">
 <h3 className="text-base font-bold text-slate-800 flex items-center justify-center gap-2">
 <AlertCircle className="w-5 h-5 text-blue-500" />
 Επόμενη κλήση
 </h3>
 <p className="text-[11px] text-slate-400 font-medium">Η ανοιχτή εργασία μεταφέρεται σε αυτή την ημερομηνία και ώρα</p>
 </div>

 <div className="bg-slate-50 p-5 rounded-lg border border-slate-200 shadow-sm">
 <div className="space-y-4">
 <div className="space-y-1.5">
 <label className="text-[10px] font-bold text-slate-500 uppercase block text-center">Task Title</label>
 <Input
 value={autoTask?.title || ''}
 onChange={(e) => setAutoTask(prev => ({ ...prev!, title: e.target.value }))}
 className="h-10 bg-white border-slate-200 text-sm font-bold text-center text-slate-800 rounded-lg shadow-sm"
 />
 </div>
 <div className="grid grid-cols-2 gap-3">
 <div className="space-y-1.5">
 <label className="text-[10px] font-bold text-slate-400 uppercase block px-1 text-center">Ημερομηνία & ώρα</label>
 <Input
 type="datetime-local"
 value={autoTask?.date || ''}
 onChange={(e) => setAutoTask(prev => ({ ...prev!, date: e.target.value }))}
 className="h-10 bg-white border-slate-200 rounded-lg font-bold px-3 text-xs shadow-sm"
 />
 </div>
 <div className="space-y-1.5">
 <label className="text-[10px] font-bold text-slate-400 uppercase block px-1 text-center">Type</label>
 <Select
 value={autoTask?.type || 'call'}
 onChange={(val) => setAutoTask(prev => ({ ...prev!, type: val }))}
 options={[
 { value: 'call', label: 'Call' },
 { value: 'email', label: 'Email' }
 ]}
 className="h-10 bg-white border-slate-200 rounded-lg font-bold px-3 text-xs shadow-sm"
 />
 </div>
 </div>
 </div>
 </div>

 <div className="flex gap-2">
 <Button variant="ghost" onClick={() => setWorkflowStep(3)} className="h-11 flex-1 rounded-lg font-bold text-slate-400 hover:bg-slate-50 text-xs">Back</Button>
 <Button
 onClick={handleCompleteWorkflow}
 className="h-11 flex-[2] bg-slate-900 text-white hover:bg-black rounded-lg font-bold text-sm shadow-md transition-all active:scale-[0.98]"
 disabled={!autoTask?.date || !autoTask?.title}
 >
 Save Interaction
 </Button>
 </div>
 </div>
 )}
 </div>
 )}
 </div>
 </CardContent>
 </Card>
 );

 return (
 <>
 <div className="max-w-[1600px] mx-auto pb-10 animate-in fade-in slide-in-from-top-4 duration-700 bg-slate-50 min-h-screen">
 {/* Top Navigation Bar */}
 <div className="px-6 py-3 border-b border-slate-200 bg-white flex flex-wrap items-center gap-4 shadow-sm relative z-10 rounded-t-xl md:rounded-none">
 <Button variant="ghost" onClick={() => window.history.back()} className="text-blue-600 font-bold hover:bg-blue-50 px-3 h-8">
 <ArrowLeft className="w-4 h-4 mr-2" /> {t('Πίσω στις επαφές', 'Back to Contacts')}
 </Button>
 <div className="h-6 w-px bg-slate-200"></div>
 <h2 className="text-base font-black text-slate-800 tracking-tight">{customer.firstName} {customer.lastName}</h2>
 {Boolean((customer as any)?.isBeautyDoctorsMember || (customerRecord?.record as any)?.customer?.isBeautyDoctorsMember || customerRecord?.record || customer?.source) && (
 <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200">
 ★ {t('Μέλος Beauty Doctors', 'Beauty Doctors Member')}
 </span>
 )}
 {emailBounced && (
 <span
   title={emailBounceReason || t('Το email επέστρεψε ως ανεπίδοτο — όλα τα αυτόματα email έχουν ανασταλεί', 'Email address bounced — all automated emails are suppressed')}
   className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-red-100 text-red-700 border border-red-200"
 >
   <AlertCircle className="w-3 h-3" /> {t('Ανεπίδοτο email', 'Email Bounced')}
 </span>
 )}
 {/* Right side - Contact creation info */}
 <div className="ml-auto flex flex-wrap items-center gap-3">
 <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
 <UserPlus className="w-3.5 h-3.5 text-emerald-500" />
 <div className="flex flex-col leading-none">
 <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{t('Δημιουργία επαφής', 'Contact Created')}</span>
 <span className="text-[11px] font-bold text-slate-700">
 {t('μέσω', 'via')} {sourceLabel(customer.source || (customerRecord?.record as any)?.source)} &nbsp;·&nbsp; {customer.createdAt || (customerRecord?.record as any)?.createdAt ? new Date(customer.createdAt || (customerRecord?.record as any)?.createdAt).toLocaleDateString(isGreek ? 'el-GR' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
 </span>
 {(customer as any).facebookAdName && (
 <span className="text-[10px] font-bold text-blue-600 flex items-center gap-1 mt-0.5">
 <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
 {t('Διαφήμιση', 'Ad')}: {(customer as any).facebookAdName}
 </span>
 )}
 </div>
 </div>
 <Badge className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-lg border ${isConverted ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-blue-50 text-blue-600 border-blue-200'}`}>
 {leadStatusLabel(profileStatus, isGreek)}
 </Badge>
 </div>
 </div>

 {/* 3-Column CSS Grid Layout */}
 <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-4">
 
 {/* --- LEFT COLUMN (~25% width) --- */}
 <div className="col-span-1 md:col-span-3 space-y-6">
 {/* Profile Card */}
 <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col items-center text-center">
 <div className="relative mb-3">
 <div className="w-14 h-14 rounded-full bg-slate-800 border-[3px] border-white shadow-xl flex items-center justify-center font-black text-xl text-white">
 {getInitials(customer.firstName, customer.lastName)}
 </div>
 <div className={`absolute bottom-0 right-0 w-4 h-4 rounded-full border-2 border-white ${isConverted ? 'bg-emerald-500' : 'bg-blue-500'}`} />
 </div>
 <h1 className="text-base font-black text-slate-900 tracking-tight">{customer.firstName} {customer.lastName}</h1>
 {Boolean((customer as any)?.isBeautyDoctorsMember || (customerRecord?.record as any)?.customer?.isBeautyDoctorsMember || customerRecord?.record || customer?.source) && (
 <span className="mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
 ★ {t('Μέλος Beauty Doctors', 'Beauty Doctors Member')}
 </span>
 )}
 {((customer as any)?.invitationSentAt || (customerRecord?.record as any)?.customer?.invitationSentAt) && (
 <p className="text-[10px] font-semibold text-slate-400 mt-1">
 {t('Η πρόσκληση στάλθηκε', 'Invitation sent')}: {new Date((customer as any)?.invitationSentAt || (customerRecord?.record as any)?.customer?.invitationSentAt).toLocaleString('el-GR')}
 </p>
 )}
 <p className={`text-xs font-bold mt-0.5 flex items-center justify-center gap-1 truncate max-w-full ${emailBounced ? 'text-red-600 line-through' : 'text-slate-500'}`}><Mail className={`w-3 h-3 flex-shrink-0 ${emailBounced ? 'text-red-500' : 'text-slate-400'}`} /> <span className="truncate">{customer.email}</span></p>
 {emailBounced && (
 <div className="mt-2 w-full rounded-lg bg-red-50 border border-red-200 p-2.5 text-left space-y-1">
   <div className="flex items-center justify-between gap-2">
     <span className="text-[10px] font-black uppercase tracking-wider text-red-700 flex items-center gap-1">
       <AlertCircle className="w-3 h-3" /> {t('Ανεπίδοτο email', 'Email Bounced')} ({emailBounceType || t('Μόνιμο', 'Permanent')})
     </span>
     {isAdmin && bounceUserId && (
       <button
         type="button"
         disabled={isClearingBounce}
         onClick={handleClearEmailBounce}
         className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-white border border-red-300 text-red-700 hover:bg-red-600 hover:text-white transition-colors disabled:opacity-50"
       >
         {isClearingBounce ? '...' : t('Εκκαθάριση', 'Clear')}
       </button>
     )}
   </div>
   <p className="text-[10px] text-red-700/90 leading-snug">
     {t('Δεν θα σταλούν άλλα email σε αυτή τη διεύθυνση μέχρι να ενημερωθεί ή να γίνει εκκαθάριση.', 'No further emails will be sent to this address until updated or cleared.')}
   </p>
   {emailBounceReason && (
     <p className="text-[9px] text-red-600/80 break-words line-clamp-2" title={emailBounceReason}>
       {emailBounceReason}
     </p>
   )}
   {emailBouncedAt && (
     <p className="text-[9px] text-red-500/80">
       {t('Καταγράφηκε', 'Recorded')}: {new Date(emailBouncedAt).toLocaleString('el-GR')}
     </p>
   )}
 </div>
 )}
 
 {/* Profile actions, in the order the client asked for: Call, New Appointment, Task, Note, Edit */}
 <div className="mt-4 w-full flex flex-wrap justify-center gap-x-1 gap-y-2">
 <button type="button" onClick={() => { setActiveTab('overview'); setShowPhoneCallModal(true); }} className="flex flex-col items-center gap-1 group w-[58px]">
 <div className="w-9 h-9 rounded-full border border-slate-200 shadow-sm flex items-center justify-center text-slate-600 group-hover:bg-blue-50 group-hover:text-blue-600 group-hover:border-blue-200 transition-all group-hover:scale-105">
 <PhoneCall className="w-4 h-4" />
 </div>
 <span className="text-[10px] font-bold text-slate-500 group-hover:text-slate-800 leading-tight text-center">{t('Κλήση', 'Call')}</span>
 </button>
 <button type="button" onClick={() => setShowBookingModal(true)} className="flex flex-col items-center gap-1 group w-[58px]">
 <div className="w-9 h-9 rounded-full border border-slate-200 shadow-sm flex items-center justify-center text-slate-600 group-hover:bg-blue-50 group-hover:text-blue-600 group-hover:border-blue-200 transition-all group-hover:scale-105">
 <Calendar className="w-4 h-4" />
 </div>
 <span className="text-[10px] font-bold text-slate-500 group-hover:text-slate-800 leading-tight text-center">{t('Νέο Ραντεβού', 'New Appointment')}</span>
 </button>
 <button type="button" onClick={() => setShowTaskModal(true)} className="flex flex-col items-center gap-1 group w-[58px]">
 <div className="w-9 h-9 rounded-full border border-slate-200 shadow-sm flex items-center justify-center text-slate-600 group-hover:bg-blue-50 group-hover:text-blue-600 group-hover:border-blue-200 transition-all group-hover:scale-105">
 <CheckCircle className="w-4 h-4" />
 </div>
 <span className="text-[10px] font-bold text-slate-500 group-hover:text-slate-800 leading-tight text-center">{t('Εργασία', 'Task')}</span>
 </button>
 <button type="button" onClick={() => { setActiveTab('notes'); setShowNoteModal(true); }} className="flex flex-col items-center gap-1 group w-[58px]">
 <div className="w-9 h-9 rounded-full border border-slate-200 shadow-sm flex items-center justify-center text-slate-600 group-hover:bg-purple-50 group-hover:text-purple-600 group-hover:border-purple-200 transition-all group-hover:scale-105">
 <FileText className="w-4 h-4" />
 </div>
 <span className="text-[10px] font-bold text-slate-500 group-hover:text-slate-800 leading-tight text-center">{t('Σημείωση', 'Note')}</span>
 </button>
 <button type="button" onClick={startEditCore} className="flex flex-col items-center gap-1 group w-[58px]">
 <div className="w-9 h-9 rounded-full border border-slate-200 shadow-sm flex items-center justify-center text-slate-600 group-hover:bg-blue-50 group-hover:text-blue-600 group-hover:border-blue-200 transition-all group-hover:scale-105">
 <Edit2 className="w-4 h-4" />
 </div>
 <span className="text-[10px] font-bold text-slate-500 group-hover:text-slate-800 leading-tight text-center">{t('Επεξεργασία', 'Edit')}</span>
 </button>
 </div>
 </div>

 {/* About this contact Card */}
 <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
 <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex justify-between items-center cursor-pointer hover:bg-slate-100 transition-colors">
 <h3 className="font-bold text-slate-800 text-xs flex items-center gap-2">
 {t('Στοιχεία επαφής', 'About this contact')} {isEditingCore && <span className="text-blue-500 font-medium">{t('(Επεξεργασία)', '(Editing)')}</span>}
 </h3>
 <div className="flex items-center gap-3">
 {isEditingCore ? (
 <button 
 onClick={(e) => { e.stopPropagation(); handleSaveCoreProperties(); }} 
 className="text-[10px] bg-blue-600 hover:bg-blue-700 text-white px-2 py-1 rounded shadow-sm font-bold transition-all"
 >
 {t('Αποθήκευση', 'Save')}
 </button>
 ) : (
 <button 
 onClick={(e) => { e.stopPropagation(); startEditCore(); }} 
 className="text-[10px] text-slate-400 hover:text-slate-800 font-bold transition-colors"
 >
 {t('Επεξεργασία', 'Edit')}
 </button>
 )}
 <ChevronDown className="w-3 h-3 text-slate-500" />
 </div>
 </div>
 <div className="p-4 space-y-3">
 <div className="group relative">
 <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">{t('Όνομα', 'First Name')}</span>
 {isEditingCore ? (
 <input type="text" className="w-full text-xs font-bold text-slate-800 border-b border-blue-300 focus:outline-none focus:border-blue-600 bg-transparent py-1" value={editedProperties.firstName || ''} onChange={(e) => setEditedProperties({...editedProperties, firstName: e.target.value})} />
 ) : (
 <span className="text-xs font-bold text-slate-800 group-hover:bg-slate-50 p-1 -ml-1 rounded transition-colors block">{customer.firstName}</span>
 )}
 </div>
 <div className="group relative">
 <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">{t('Επώνυμο', 'Last Name')}</span>
 {isEditingCore ? (
 <input type="text" className="w-full text-xs font-bold text-slate-800 border-b border-blue-300 focus:outline-none focus:border-blue-600 bg-transparent py-1" value={editedProperties.lastName || ''} onChange={(e) => setEditedProperties({...editedProperties, lastName: e.target.value})} />
 ) : (
 <span className="text-xs font-bold text-slate-800 group-hover:bg-slate-50 p-1 -ml-1 rounded transition-colors block">{customer.lastName}</span>
 )}
 </div>
 <div className="group relative">
 <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">{t('Τηλέφωνο', 'Phone Number')}</span>
 {isEditingCore ? (
 <input type="text" className="w-full text-xs font-bold text-slate-800 border-b border-blue-300 focus:outline-none focus:border-blue-600 bg-transparent py-1" value={editedProperties.phone || ''} onChange={(e) => setEditedProperties({...editedProperties, phone: e.target.value})} />
 ) : (
 <span className="text-xs font-bold text-slate-800 group-hover:bg-slate-50 p-1 -ml-1 rounded transition-colors block">{customer.phone || 'N/A'}</span>
 )}
 </div>
 <div className="group relative">
 <span className="block text-[9px] font-black uppercase tracking-widest text-blue-500 mb-0.5">{t('Κλινική', 'Clinic (Ιατρείο)')}</span>
 {isEditingCore ? (
 <input type="text" placeholder={t('Προσθήκη κλινικής...', 'Add manual clinic...')} className="w-full text-xs font-bold text-slate-800 border-b border-blue-300 focus:outline-none focus:border-blue-600 bg-transparent py-1" value={editedProperties.metadata?.manualClinic || ''} onChange={(e) => setEditedProperties({...editedProperties, metadata: { ...editedProperties.metadata, manualClinic: e.target.value }})} />
 ) : (
 <span className="text-xs font-bold text-slate-800 group-hover:bg-slate-50 p-1 -ml-1 rounded transition-colors block">{customer.metadata?.manualClinic || t('Δεν έχει οριστεί', 'Not specified')}</span>
 )}
 </div>
 <div className="group relative">
 <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">Email</span>
 {isEditingCore ? (
 <input type="email" placeholder="customer@email.com" className="w-full text-xs font-bold text-slate-800 border-b border-blue-300 focus:outline-none focus:border-blue-600 bg-transparent py-1" value={editedProperties.email || ''} onChange={(e) => setEditedProperties({...editedProperties, email: e.target.value})} />
 ) : (
 <span className={`text-xs font-bold p-1 -ml-1 rounded transition-colors block cursor-pointer truncate ${emailBounced ? 'text-red-600 line-through hover:bg-red-50' : 'text-blue-600 group-hover:bg-blue-50'}`} onClick={() => setShowEmailModal(true)}>{customer.email || 'N/A'}</span>
 )}
 </div>
 <div>
 <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">{isGreek ? 'Κατάσταση' : 'Lead Status'}</span>
 <Badge className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md border shadow-sm ${isConverted ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-blue-50 text-blue-600 border-blue-200'}`}>{leadStatusLabel(profileStatus, isGreek)}</Badge>
 {derivedStatus === 'lost' && ((customer as any)?.metadata?.lostReason || (customerRecord?.record as any)?.metadata?.lostReason) && (
 <span className="block text-[10px] font-semibold text-red-500 mt-1">{t('Αιτία', 'Reason')}: {(customer as any)?.metadata?.lostReason || (customerRecord?.record as any)?.metadata?.lostReason}</span>
 )}
 </div>
 <div className="group relative">
 <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">{t('Πηγή', 'Source')}</span>
 <span className="text-xs font-bold text-slate-800 group-hover:bg-slate-50 p-1 -ml-1 rounded transition-colors block">{sourceLabel(customer.source)}</span>
 </div>
 {customer.notes && (
 <div className="group relative mt-2">
 <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mb-0.5">{t('Σχόλια φόρμας / Σημειώσεις', 'Form Comments / Notes')}</span>
 <div className="text-xs font-medium text-slate-700 bg-slate-50 border border-slate-100 p-2 rounded-lg mt-1 whitespace-pre-wrap max-h-32 overflow-y-auto custom-scrollbar">
 {customer.notes}
 </div>
 </div>
 )}
 </div>
 </div>
 </div>

 {/* --- MIDDLE COLUMN (~50% width) --- */}
 <div className="col-span-1 md:col-span-6 space-y-6">
 
 {/* Main Interaction Flow Component */}
 {renderInteractionFlow()}

 {/* Tabs / Feed Container */}
 <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
 <div className="flex overflow-x-auto border-b border-slate-200 px-2 bg-slate-50/50">
 {(['overview', 'activities', 'notes', 'appointments'] as const).map(tab => (
 <button
 key={tab}
 onClick={() => setActiveTab(tab)}
 className={`px-5 py-4 text-xs font-black uppercase tracking-widest transition-colors relative whitespace-nowrap ${activeTab === tab ? 'text-slate-900' : 'text-slate-400 hover:text-slate-600'}`}
 >
 {tab === 'appointments' ? (
 <span className="flex items-center gap-1.5">
 <CalendarDays className="w-3.5 h-3.5" />
 {t('Ραντεβού', 'Appointments')}
 {hubspotData?.deals?.length > 0 && (
 <span className="bg-[#ff7a59] text-white text-[9px] font-black rounded-full w-4 h-4 flex items-center justify-center">
 {hubspotData.deals.length}
 </span>
 )}
 </span>
 ) : (isGreek ? (({ overview: 'Επισκόπηση', activities: 'Δραστηριότητες', notes: 'Σημειώσεις' } as Record<string, string>)[tab] || tab) : tab)}
 {activeTab === tab && <div className="absolute bottom-[-1px] left-0 w-full h-0.5 bg-blue-600" />}
 </button>
 ))}
 </div>

 {/* Content Area */}
 <div className="p-8">
 <div className="space-y-6">
  <div className="flex justify-between items-center mb-8">
  <h3 className="font-black text-slate-800 text-base flex items-center gap-2">
   <Activity className="w-5 h-5 text-blue-600" />
   {activeTab === 'overview' ? t('Ροή δραστηριότητας', 'Activity Feed') : activeTab === 'activities' ? t('Δραστηριότητες', 'Activities') : activeTab === 'notes' ? t('Σημειώσεις', 'Notes') : t('Ραντεβού HubSpot', 'HubSpot Appointments')}
  </h3>
  </div>
  
  {/* Unified Timeline */}
  <div className="relative border-l-[3px] border-slate-100 ml-6 pl-10 space-y-10 pb-6">
  
  {/* Combine and Sort Timeline Items */}
  {(() => {
  const timelineItems: any[] = [];
  
  if (summary?.communications) {
    summary.communications.forEach(c => {
      if (c.metadata?.source === 'hubspot_sync') return;
      
      const itemType = c.type === 'note' ? 'note' : 'comm';
      
      if (activeTab === 'overview') {
        timelineItems.push({ type: itemType, date: new Date(c.createdAt || (c as any).timestamp || Date.now()), data: c });
      } else if (activeTab === 'activities') {
        const isTask = c.subject && c.subject.toLowerCase().includes('task');
        if (c.type !== 'note' || isTask) {
          timelineItems.push({ type: itemType, date: new Date(c.createdAt || (c as any).timestamp || Date.now()), data: c });
        }
      } else if (activeTab === 'notes') {
        if (c.type === 'note' || c.type === 'email') {
          // If it's an email in notes tab, let's treat it as note so it renders nicely or keep as comm
          // The user requested emails to be in notes. We keep itemType which is 'comm' for emails.
          timelineItems.push({ type: itemType, date: new Date(c.createdAt || (c as any).timestamp || Date.now()), data: c });
        }
      }
    });
  }

  if (activeTab === 'overview' || activeTab === 'activities') {
    if (summary?.actions) {
      summary.actions.forEach(a => timelineItems.push({ type: 'action', date: new Date(a.createdAt || Date.now()), data: a }));
    }
    if (summary?.appointments) {
      summary.appointments.forEach(a => timelineItems.push({ type: 'appointment', date: new Date(a.startTime || Date.now()), data: a }));
    }
  }

  // Appointments tab: show local CRM appointments even if HubSpot isn't loaded yet
  if (activeTab === 'appointments' && !hubspotData && summary?.appointments) {
    summary.appointments.forEach(a => timelineItems.push({ type: 'appointment', date: new Date(a.startTime || Date.now()), data: a }));
  }

  // Inject raw "Form Comments / Notes" field as a timeline card in Notes tab
  const rawNotes = customer?.notes || (customerRecord?.record as any)?.notes;
  if (rawNotes && (activeTab === 'overview' || activeTab === 'notes')) {
    timelineItems.push({
      type: 'form_note',
      date: new Date(customer?.createdAt || (customerRecord?.record as any)?.createdAt || Date.now()),
      data: { content: rawNotes }
    });
  }
  
  if (activeTab === 'overview') {
    // Create a lead created event
    timelineItems.push({ type: 'created', date: new Date(customer.createdAt), data: null });
  }

  // Inject HubSpot Data
  if (hubspotData) {
    if (activeTab === 'overview' || activeTab === 'activities') {
      const bookedDeals = hubspotData.deals?.filter((d: any) => !d.stage?.toLowerCase().includes('lost'));
      bookedDeals?.forEach((deal: any) => {
        timelineItems.push({
          type: 'hubspot_deal',
          date: new Date(deal.date),
          data: deal
        });
      });
    }
    // Dedicated Appointments tab: show ALL HubSpot deals + local appointments
    if (activeTab === 'appointments') {
      hubspotData.deals?.forEach((deal: any) => {
        timelineItems.push({
          type: 'hubspot_deal',
          date: new Date(deal.date),
          data: deal
        });
      });
      // Also add local CRM appointments in this tab
      if (summary?.appointments) {
        summary.appointments.forEach(a => timelineItems.push({ type: 'appointment', date: new Date(a.startTime || Date.now()), data: a }));
      }
    }
    if (activeTab === 'overview' || activeTab === 'notes' || activeTab === 'activities') {
      hubspotData.summaryNotes?.forEach((note: any) => {
        const isNote = note.title?.toLowerCase() === 'note';
        
        // Hide pure notes from Activities tab
        if (activeTab === 'activities' && isNote) return;
        
        // Hide non-notes (tasks/calls/emails/meetings) from Notes tab
        if (activeTab === 'notes' && !isNote) return;

        timelineItems.push({
          type: 'hubspot_note',
          date: new Date(note.date),
          data: note
        });
      });
    }
  }

  timelineItems.sort((a, b) => b.date.getTime() - a.date.getTime());

  if (timelineItems.length === 0) {
    return (
      <div className="text-center text-slate-400 py-10 font-medium">
        No {activeTab} to show yet.
      </div>
    );
  }

  return timelineItems.map((item, idx) => {
  let icon = <Activity className="w-5 h-5 text-slate-400" />;
  let iconBg ="bg-white border-slate-200";
  let content = null;

  if (item.type === 'created') {
  icon = <UserPlus className="w-5 h-5 text-emerald-600" />;
  iconBg ="bg-emerald-50 border-emerald-200";
  content = (
  <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-sm font-medium text-slate-600 shadow-sm">
  <span className="font-bold text-slate-900 block mb-1">{t('Δημιουργία επαφής', 'Contact created')}</span> 
  {t('Η επαφή δημιουργήθηκε μέσω', 'This contact was created via')} {sourceLabel(customer.source)}.
  </div>
  );
  } else if (item.type === 'note') {
  const isTask = item.data?.subject?.toLowerCase().includes('task');
  icon = isTask ? <ClipboardCheck className="w-5 h-5 text-amber-600" /> : <FileText className="w-5 h-5 text-purple-600" />;
  iconBg = isTask ? "bg-amber-50 border-amber-200" : "bg-purple-50 border-purple-200";
  content = (
  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm hover:shadow-md transition-all group">
  <div className="flex justify-between items-center mb-3">
  <span className="font-bold text-slate-900 text-sm flex items-center gap-2">
    {isTask ? (
       <><span className="bg-amber-100 text-amber-700 text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded">HubSpot</span> Task</>
    ) : 'Note'}
  </span>
  <span className="text-[11px] font-bold text-slate-400">{item.date.toLocaleString()}</span>
  </div>
  <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-4 rounded-lg border border-slate-100">{item.data.content || item.data.text || item.data.note || item.data.notes}</p>
  </div>
  );
  } else if (item.type === 'form_note') {
  icon = <FileText className="w-5 h-5 text-emerald-600" />;
  iconBg = "bg-emerald-50 border-emerald-200";
  content = (
    <div className="bg-white border border-emerald-200 rounded-xl p-5 shadow-sm hover:shadow-md transition-all">
      <div className="flex justify-between items-center mb-3">
        <span className="font-bold text-slate-900 text-sm flex items-center gap-2">
          <span className="bg-emerald-100 text-emerald-700 text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded">Form</span>
          Form Comments / Notes
        </span>
        <span className="text-[11px] font-bold text-slate-400">{item.date.toLocaleString()}</span>
      </div>
      <div className="text-sm text-slate-700 leading-relaxed bg-emerald-50 p-4 rounded-lg border border-emerald-100 whitespace-pre-wrap max-h-48 overflow-y-auto custom-scrollbar">
        {item.data.content}
      </div>
    </div>
  );
  } else if (item.type === 'comm') {
  const isCall = item.data.type === 'call';
  icon = isCall ? <PhoneCall className="w-5 h-5 text-blue-600" /> : <Mail className="w-5 h-5 text-indigo-600" />;
  iconBg = isCall ?"bg-blue-50 border-blue-200" :"bg-indigo-50 border-indigo-200";
  content = (
  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm hover:shadow-md transition-all group">
  <div className="flex justify-between items-center mb-3">
  <span className="font-bold text-slate-900 text-sm flex items-center gap-2">
  {isCall ? 'Logged a Call' : 'Logged an Email'}
  </span>
  <span className="text-[11px] font-bold text-slate-400">{item.date.toLocaleString()}</span>
  </div>
  <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-4 rounded-lg border border-slate-100">{item.data.notes}</p>
  {item.data.metadata?.outcome && (
  <Badge className="mt-3 bg-slate-800 text-white text-[10px] font-bold uppercase tracking-widest px-2.5">{item.data.metadata.outcome.replace('_', ' ')}</Badge>
  )}
  </div>
  );
  } else if (item.type === 'appointment') {
  icon = <Calendar className="w-5 h-5 text-amber-600" />;
  iconBg ="bg-amber-50 border-amber-200";
  content = (
  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm hover:shadow-md transition-all">
  <div className="flex justify-between items-center mb-3">
  <span className="font-bold text-slate-900 text-sm">Appointment: {item.data.serviceName}</span>
  <span className="text-[11px] font-bold text-slate-400">{item.date.toLocaleString()}</span>
  </div>
  <div className="text-sm text-slate-600 font-medium mb-4 flex items-center gap-2">
  <Badge className={`${item.data.status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'} text-[10px] font-black uppercase`}>
  {item.data.status}
  </Badge>
  <span>at {item.data.clinicName}</span>
  </div>
  <div className="flex gap-2 items-center border-t border-slate-100 pt-3">
  {['COMPLETED', 'EXECUTED'].includes(String(item.data.status || '').toUpperCase()) ? (
  <span className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200">
    <Lock className="w-3.5 h-3.5" /> Locked
  </span>
  ) : ['CANCELLED', 'NO_SHOW', 'DELETED'].includes(String(item.data.status || '').toUpperCase()) ? null : (
  <>
  {/* Complete only on active appointments that have started */}
  {['PENDING', 'CONFIRMED', 'ARRIVED', 'IN_PROGRESS'].includes(String(item.data.status || '').toUpperCase()) && new Date(item.data.startTime).getTime() <= Date.now() && (
  <Button size="sm" className="h-8 text-[11px] font-bold text-white bg-emerald-500 hover:bg-emerald-600 shadow-sm" onClick={() => handleUpdateAppointmentStatus(item.data.id, 'COMPLETED', item.data)}>Complete</Button>
  )}
  <Button size="sm" variant="outline" className="h-8 text-[11px] font-bold text-slate-600 border-slate-200 hover:bg-slate-50" onClick={() => { setSelectedAppointmentForEdit(item.data); setShowBookingModal(true); }}>Edit</Button>
  </>
  )}
  </div>
  </div>
  );
  } else if (item.type === 'hubspot_deal') {
    icon = <CalendarDays className="w-5 h-5 text-[#ff7a59]" />;
    iconBg = "bg-[#ff7a59]/10 border-[#ff7a59]/20";
    content = (
      <div className="bg-white border border-[#ff7a59]/30 rounded-xl p-5 shadow-sm hover:shadow-md transition-all relative overflow-hidden">
        <div className="absolute top-0 right-0 w-8 h-8 bg-[#ff7a59]/10 flex items-center justify-center rounded-bl-xl font-black text-[#ff7a59] text-[10px]">HS</div>
        <div className="flex justify-between items-center mb-3 pr-6">
          <span className="font-bold text-slate-900 text-sm flex items-center gap-2">HubSpot Appointment: {item.data.name}</span>
          <span className="text-[11px] font-bold text-slate-400">{item.date.toLocaleString()}</span>
        </div>
        <div className="flex flex-wrap gap-3 text-xs font-medium text-slate-600 mb-3">
          <span className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded"><DollarSign className="w-3.5 h-3.5 text-[#ff7a59]" /> {item.data.amount || '0'}</span>
          <span className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded"><Briefcase className="w-3.5 h-3.5 text-slate-400" /> Pipeline: {item.data.pipeline}</span>
        </div>
        <Badge className="bg-[#ff7a59]/10 text-[#ff7a59] border-0 text-[10px] font-bold uppercase tracking-wider">{item.data.stage}</Badge>
      </div>
    );
  } else if (item.type === 'hubspot_note') {
    const isTask = item.data.title?.toLowerCase().includes('task');
    const isCall = item.data.title?.toLowerCase().includes('call');
    const isEmail = item.data.title?.toLowerCase().includes('email');
    
    if (isTask) {
      icon = <ClipboardCheck className="w-5 h-5 text-[#ff7a59]" />;
    } else if (isCall) {
      icon = <PhoneCall className="w-5 h-5 text-[#ff7a59]" />;
    } else if (isEmail) {
      icon = <Mail className="w-5 h-5 text-[#ff7a59]" />;
    } else {
      icon = <FileText className="w-5 h-5 text-[#ff7a59]" />;
    }
    iconBg = "bg-[#ff7a59]/10 border-[#ff7a59]/20";
    content = (
      <div className="bg-white border border-[#ff7a59]/30 rounded-xl p-5 shadow-sm hover:shadow-md transition-all relative overflow-hidden">
        <div className="absolute top-0 right-0 w-8 h-8 bg-[#ff7a59]/10 flex items-center justify-center rounded-bl-xl font-black text-[#ff7a59] text-[10px]">HS</div>
        <div className="flex justify-between items-center mb-3 pr-6">
          <span className="font-bold text-slate-900 text-sm flex items-center gap-2">HubSpot Activity: {item.data.title}</span>
          <span className="text-[11px] font-bold text-slate-400">{item.date.toLocaleString()}</span>
        </div>
        {item.data.body ? (
          <div className="text-sm text-slate-700 leading-relaxed bg-[#ff7a59]/5 p-4 rounded-lg border border-[#ff7a59]/10 prose prose-sm max-w-none prose-p:my-1" dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.data.body) }} />
        ) : (
          <div className="text-sm text-slate-400 italic">No detailed notes.</div>
        )}
      </div>
    );
  } else if (item.type === 'action') {
  icon = <CheckCircle className="w-5 h-5 text-slate-600" />;
  iconBg ="bg-slate-100 border-slate-300";
  content = (
  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm hover:shadow-md transition-all">
  <div className="flex justify-between items-center mb-2">
  <span className="font-bold text-slate-900 text-sm">Task: {item.data.title}</span>
  <span className="text-[11px] font-bold text-slate-400">{item.date.toLocaleString()}</span>
  </div>
  <p className="text-sm text-slate-600 font-medium mb-4">{item.data.description}</p>
  <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-lg border border-slate-100">
  <input type="checkbox" checked={item.data.status === 'completed'} onChange={async (e) => { 
  const newStatus = item.data.status === 'completed' ? 'pending' : 'completed';
  await dispatch(updateAction({ id: item.data.id, updates: { status: newStatus } })).unwrap();
  dispatch(fetchCustomerRecord({ customerId: customer.id, salespersonId: user?.id }));
  }} className="h-5 w-5 rounded-md border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer" />
  <span className="text-xs font-bold text-slate-700 uppercase tracking-tight">Mark Complete</span>
  {item.data.dueDate && (
  <span className={`ml-auto text-[10px] font-bold uppercase ${new Date(item.data.dueDate) < new Date() && item.data.status !== 'completed' ? 'text-red-500' : 'text-slate-400'}`}>
  Due: {new Date(item.data.dueDate).toLocaleDateString()}
  </span>
  )}
  </div>
  </div>
  );
  }
 
  return (
  <div key={`${item.type}-${idx}`} className="relative">
  <div className={`absolute -left-[63px] top-1 w-11 h-11 rounded-full border-[3px] ${iconBg} flex items-center justify-center shadow-sm z-10`}>
  {icon}
  </div>
  {content}
  </div>
  );
  });
  })()}
  </div>
  </div>
 </div>
</div>
 </div>

 {/* --- RIGHT COLUMN (~25% width) --- */}
 <div className="col-span-1 md:col-span-3 space-y-6">

 {/* Deals / Appointments Widget */}
 <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
 <div className="bg-slate-50 border-b border-slate-200 px-5 py-4 flex justify-between items-center cursor-pointer hover:bg-slate-100 transition-colors">
 <h3 className="font-bold text-slate-800 text-sm">Appointments ({summary?.appointments?.length || 0})</h3>
 <Button size="sm" variant="ghost" className="h-6 w-6 p-0 hover:bg-blue-100 text-blue-600 rounded-md" onClick={() => setShowBookingModal(true)}>
 <Plus className="w-4 h-4" />
 </Button>
 </div>
 <div className="p-2">
 {summary?.appointments?.length === 0 ? (
 <div className="text-center p-6 text-xs font-medium text-slate-400">No appointments booked.</div>
 ) : (
 <div className="space-y-1">
 {summary?.appointments?.slice(0, 3).map(apt => (
 <div key={apt.id} className="rounded-lg p-3 hover:bg-slate-50 cursor-pointer border border-transparent hover:border-slate-100 transition-all" onClick={() => { setSelectedAppointmentForEdit(apt); setShowBookingModal(true); }}>
 <div className="font-bold text-sm text-slate-900 mb-0.5">{apt.serviceName}</div>
 <div className="text-[11px] font-medium text-slate-500 mb-2">{new Date(apt.startTime).toLocaleString()}</div>
 <Badge className={`text-[9px] font-black uppercase tracking-widest ${apt.status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>{apt.status}</Badge>
 </div>
 ))}
 {summary?.appointments && summary.appointments.length > 3 && (
 <div className="text-center text-xs font-bold text-blue-600 py-3 cursor-pointer hover:bg-blue-50 rounded-b-lg transition-colors">View all {summary.appointments.length} appointments</div>
 )}
 </div>
 )}
 </div>
 </div>

 {/* Financials / Payments Widget — only roles allowed to see revenue */}
 {canSeeFinancials && (
 <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
 <div className="bg-slate-50 border-b border-slate-200 px-5 py-4 flex justify-between items-center cursor-pointer hover:bg-slate-100 transition-colors">
 <h3 className="font-bold text-slate-800 text-sm">Financials</h3>
 </div>
 <div className="p-5">
 <div className="flex justify-between items-center mb-4">
 <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Lifetime Value</span>
 <span className="text-base font-black text-emerald-600">€{(Number(summary?.summary?.lifetimeValue) || 0).toFixed(2)}</span>
 </div>
 <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mb-2">
 <div className="bg-emerald-500 h-full w-full"></div>
 </div>
 <p className="text-[10px] font-bold text-slate-400 text-right">Total Revenue Generated</p>
 </div>
 </div>
 )}

 </div>
 </div>

 </div>
 {/* Diary Modal */}
 {showDiaryModal && (
 <div className="fixed inset-0 z-[99999] bg-slate-900/60 backdrop-blur-sm flex justify-center items-center p-4">
 <div className="bg-gray-50 flex flex-col w-[95vw] h-[95vh] rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
 <div className="bg-white border-b border-gray-100 flex items-center justify-between px-6 py-4">
 <h3 className="font-black text-xl text-gray-900">Clinic Sales Diary</h3>
 <Button variant="ghost" className="hover:bg-red-50 text-gray-500 hover:text-red-500 rounded-xl" onClick={() => setShowDiaryModal(false)}>
 <X className="w-6 h-6" />
 </Button>
 </div>
 <div className="flex-1 overflow-y-auto">
 <StaffDiary onNewAppointment={() => {
 setShowDiaryModal(false);
 setShowBookingModal(true);
 }} />
 </div>
 </div>
 </div>
 )}

 {/* Modals */}


 {/* Phone Call Notes Modal */}
 {showPhoneCallModal && (
 <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in">
 <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg border border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
 <div className="flex justify-between items-center mb-2">
 <h3 className="font-bold text-slate-800 flex items-center gap-2">
 <PhoneCall className="w-4 h-4 text-slate-400" /> {editingLogId ?"Edit Phone Call Notes" :"Add Phone Call Notes"}
 </h3>
  <button
    type="button"
    onClick={() => { setShowPhoneCallModal(false); setPhoneCallNotes(""); setEditingLogId(null); }}
    className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-all flex items-center justify-center cursor-pointer border border-slate-200 shadow-sm shrink-0"
    title="Close"
  >
    <X className="w-4 h-4 stroke-[2.5]" />
  </button>
 </div>
 <div className="space-y-4">
 <Textarea
 placeholder="Write down important notes from the phone call..."
 value={phoneCallNotes}
 onChange={(e) => setPhoneCallNotes(e.target.value)}
 className="min-h-[120px] resize-none"
 />
 <div className="flex justify-end gap-2">
 <Button variant="outline" onClick={() => { setShowPhoneCallModal(false); setPhoneCallNotes(""); setEditingLogId(null); }}>Cancel</Button>
 <Button className="bg-slate-800 hover:bg-slate-900 text-white" onClick={handleSavePhoneCallNotes}>
 {editingLogId ?"Update Notes" :"Save Notes"}
 </Button>
 </div>
 </div>
 </div>
 </div>
 )}

 {/* Email Log Modal */}
 {showEmailModal && (
 <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in">
 <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg border border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
 <div className="flex justify-between items-center mb-2">
 <h3 className="font-bold text-slate-800 flex items-center gap-2">
 <Mail className="w-4 h-4 text-slate-400" /> {editingLogId ?"Edit Email Log" :"Log Sent Email"}
 </h3>
  <button
    type="button"
    onClick={() => { setShowEmailModal(false); setEmailNotes(""); setEditingLogId(null); }}
    className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-all flex items-center justify-center cursor-pointer border border-slate-200 shadow-sm shrink-0"
    title="Close"
  >
    <X className="w-4 h-4 stroke-[2.5]" />
  </button>
 </div>
 <div className="space-y-4">
 <div>
 <label className="text-xs font-bold text-slate-500 mb-1 block">Date Sent</label>
 <Input type="datetime-local" value={emailDate} onChange={(e) => setEmailDate(e.target.value)} />
 </div>
 <div>
 <label className="text-xs font-bold text-slate-500 mb-1 block">Email Content / Body</label>
 <Textarea
 placeholder="Paste the email sent from Outlook..."
 value={emailNotes}
 onChange={(e) => setEmailNotes(e.target.value)}
 className="min-h-[120px] resize-none"
 />
 </div>
 <div className="flex justify-end gap-2 pt-2">
 <Button variant="outline" onClick={() => { setShowEmailModal(false); setEmailNotes(""); }}>Cancel</Button>
 <Button className="bg-slate-800 hover:bg-slate-900 text-white" onClick={handleSaveEmailLog}>Save Email Log</Button>
 </div>
 </div>
 </div>
 </div>
 )}

  {/* Note Modal */}
  {showNoteModal && (
  <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in">
  <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg border border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
  <div className="flex justify-between items-center mb-2">
  <h3 className="font-bold text-slate-800 flex items-center gap-2">
  <FileText className="w-4 h-4 text-slate-400" /> {editingLogId ?"Edit Note" :"Add a Note"}
  </h3>
  <button
    type="button"
    onClick={() => { setShowNoteModal(false); setNoteContent(""); setEditingLogId(null); }}
    className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-all flex items-center justify-center cursor-pointer border border-slate-200 shadow-sm shrink-0"
    title="Close"
  >
    <X className="w-4 h-4 stroke-[2.5]" />
  </button>
  </div>
  <div className="space-y-4">
  <div>
  <label className="text-xs font-bold text-slate-500 mb-1 block">Note Content</label>
  <Textarea
  placeholder="Enter your note..."
  value={noteContent}
  onChange={(e) => setNoteContent(e.target.value)}
  className="min-h-[120px] resize-none"
  />
  </div>
  <div className="flex justify-end gap-2 pt-2">
  <Button variant="outline" onClick={() => { setShowNoteModal(false); setNoteContent(""); }}>Cancel</Button>
  <Button className="bg-slate-800 hover:bg-slate-900 text-white" onClick={handleSaveNote}>Save Note</Button>
  </div>
  </div>
  </div>
  </div>
  )}

 {/* Tag Modal */}
 {showTagModal && (
 <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in">
 <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm border border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
 <div className="flex justify-between items-center mb-2">
 <h3 className="font-bold text-slate-800">Add Customer Tag</h3>
 <Button variant="ghost" size="sm" onClick={() => { setShowTagModal(false); setQuickTagInput(""); }} className="h-8 w-8 p-0">
 <X className="w-4 h-4" />
 </Button>
 </div>
 <div className="flex gap-2">
 <Input
 placeholder="e.g. VIP, Interested"
 value={quickTagInput}
 onChange={(e) => setQuickTagInput(e.target.value)}
 onKeyPress={async (e) => {
 if (e.key === 'Enter' && quickTagInput.trim()) {
 await handleDirectAddTag();
 }
 }}
 />
 <Button
 onClick={handleDirectAddTag}
 className="bg-slate-800 hover:bg-slate-900 text-white"
 >
 {t('Αποθήκευση', 'Save')}
 </Button>
 </div>
 </div>
 </div>
 )}

 {/* Task Modal */}
 {showTaskModal && (
 <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in">
 <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-200 flex flex-col max-h-[90vh]">
 <div className="p-5 border-b border-slate-100 flex items-center justify-between">
 <h2 className="text-lg font-bold text-slate-800">New Follow-up Task</h2>
 <Button variant="ghost" size="sm" onClick={() => setShowTaskModal(false)}>
 <X className="w-4 h-4" />
 </Button>
 </div>
 <div className="p-6 overflow-y-auto">
 <ActionForm
 customerId={customer.id}
 onSuccess={() => {
 setShowTaskModal(false);
 dispatch(fetchCustomerRecord({ customerId: customer.id, salespersonId: user?.id }));
 }}
 onCancel={() => setShowTaskModal(false)}
 prefilledData={{ salespersonId: user?.id }}
 />
 </div>
 </div>
 </div>
 )}

 {/* Payment Prompt Modal */}
 {isPaymentPrompt && (
 <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[99999] flex items-center justify-center p-4 animate-in fade-in zoom-in-95 duration-300">
 <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-md overflow-hidden border border-slate-100 flex flex-col max-h-[90vh] overflow-y-auto">
 <div className="p-8 border-b border-slate-50 flex items-center justify-between bg-slate-50/50">
 <div>
 <h3 className="text-xl font-black text-slate-800 tracking-tight">Finalize Transaction</h3>
 <p className="text-[10px] font-black uppercase text-slate-400 tracking-[0.2em] mt-1">Operational Checkout</p>
 </div>
 <Button variant="ghost" size="sm" onClick={() => setIsPaymentPrompt(false)} className="h-10 w-10 p-0 rounded-2xl bg-white hover:bg-slate-100 shadow-sm">
 <X className="w-5 h-5 text-slate-400" />
 </Button>
 </div>

 <div className="p-8 space-y-6">
 <div className="space-y-4">
 <div className="p-5 bg-blue-50/50 rounded-2xl border border-blue-100/50 space-y-2">
 <div className="flex items-center justify-between text-[10px] font-black uppercase text-slate-400 tracking-widest">
 <span>Treatment</span>
 <span className="text-blue-600">Verified</span>
 </div>
 <div className="text-sm font-black text-slate-900 uppercase tracking-tight truncate">
 {pendingAptObj?.serviceName || 'Standard Procedure'}
 </div>
 </div>

 <AppointmentBalanceBox
 appointmentId={pendingAptId}
 onLoaded={(s) => { if (s.total > 0 || s.paid > 0) setPaymentAmt(String(s.balance)); }}
 />

 <div className="space-y-1.5">
 <label className="text-[10px] font-black uppercase text-slate-400 tracking-[0.2em] px-1">{isGreek ? 'Ποσό που εισπράττεται τώρα (€)' : 'Amount received now (€)'}</label>
 <div className="relative group">
 <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">€</div>
 <Input
 type="number"
 placeholder="0.00"
 value={paymentAmt}
 onChange={(e) => setPaymentAmt(e.target.value)}
 className="h-14 pl-10 text-lg font-black bg-slate-50 border-slate-200 rounded-2xl focus:bg-white transition-all shadow-inner"
 />
 </div>
 </div>

 <div className="space-y-1.5">
 <label className="text-[10px] font-black uppercase text-slate-400 tracking-[0.2em] px-1">Payment Channel</label>
 <div className="grid grid-cols-2 gap-3">
 {['cash', 'card'].map(method => (
 <button
 key={method}
 onClick={() => setPaymentMethod(method)}
 className={`h-14 flex items-center justify-center gap-3 rounded-2xl border-2 transition-all font-black uppercase text-[10px] tracking-widest
 ${paymentMethod === method ? 'border-blue-600 bg-blue-50 text-blue-600 shadow-lg shadow-blue-500/10' : 'border-slate-100 bg-slate-50 text-slate-400 hover:bg-white hover:border-slate-200'}`}
 >
 {method === 'card' ? <CreditCard className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
 {method}
 </button>
 ))}
 </div>
 </div>
 </div>
 </div>

 <div className="p-8 bg-slate-50/50 border-t border-slate-50">
 <Button
 onClick={handleCompletePayment}
 className="w-full h-14 bg-slate-900 hover:bg-black text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-xl transition-all active:scale-95 flex items-center justify-center gap-3"
 >
 <CheckCircle className="w-5 h-5" />
 Release Checkout & Close
 </Button>
 </div>
 </div>
 </div>
 )}

 <CRMBookingModal
 isOpen={showBookingModal}
 customerId={effectiveId}
 customerName={fullName}
 customerEmail={email}
 customerPhone={phone}
 bookedBy={`${user?.firstName} ${user?.lastName}`}
 taskId={pendingTaskId}
 onTaskComplete={async (tid) => {
 await dispatch(updateAction({ id: tid, updates: { status: 'completed' } })).unwrap();
 dispatch(fetchCustomerRecord({ customerId: effectiveId, salespersonId: user?.id }));
 setPendingTaskId(undefined);
 }}
 onClose={() => {
 setShowBookingModal(false);
 setPendingTaskId(undefined);
 setSelectedAppointmentForEdit(null);
 }}
 initialAppointment={selectedAppointmentForEdit}
 onSuccess={async () => {
 // The server sets the lead to "Appointment booked"; nothing to overwrite here
 dispatch(fetchCustomerRecord({ customerId: effectiveId, salespersonId: user?.id }));
 }}
 />

 <DialerModal
 isOpen={showDialer}
 onClose={() => setShowDialer(false)}
 customerName={`${customer.firstName} ${customer.lastName}`}
 phoneNumber={customer.phone || 'No Number'}
 onCallEnded={handleCallEnded}
 onSkipToResult={() => {
   setShowDialer(false);
   setCallDuration(0);
   setWorkflowStep(2);
 }}
 />

 </>
 );
};

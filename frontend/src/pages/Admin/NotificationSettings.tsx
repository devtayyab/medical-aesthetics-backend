import React, { useEffect, useState } from"react";
import { confirmDialog } from "@/components/molecules/ConfirmDialog";
import { notificationsAPI } from"@/services/api";
import { Bell, Mail, Smartphone, Edit2, RefreshCcw, Save, X, Plus, Info } from"lucide-react";
import { toast } from"react-hot-toast";

interface NotificationTemplate {
 id: string;
 trigger: string;
 type: 'email' | 'push';
 subject: string;
 content: string;
 isActive: boolean;
}

export const NotificationSettings: React.FC = () => {
 const [templates, setTemplates] = useState<NotificationTemplate[]>([]);
 const [isLoading, setIsLoading] = useState(true);
 const [editingTemplate, setEditingTemplate] = useState<NotificationTemplate | null>(null);
 const [isCreating, setIsCreating] = useState(false);
 const [newTemplate, setNewTemplate] = useState<Partial<NotificationTemplate>>({
 trigger: 'APPOINTMENT_BOOKED',
 type: 'email',
 subject: '',
 content: '',
 isActive: true
 });
 const [isSaving, setIsSaving] = useState(false);
  const [currentLang, setCurrentLang] = useState<string>(
    () => localStorage.getItem('preferredLang') || 'el'
  );

  useEffect(() => {
    const handleLang = () => setCurrentLang(localStorage.getItem('preferredLang') || 'el');
    window.addEventListener('storage', handleLang);
    window.addEventListener('languagechange', handleLang);
    return () => {
      window.removeEventListener('storage', handleLang);
      window.removeEventListener('languagechange', handleLang);
    };
  }, []);
  const isEl = currentLang === 'el';

 const fetchTemplates = async () => {
 try {
 setIsLoading(true);
 const res = await notificationsAPI.getTemplates();
 setTemplates(res.data);
 } catch (error) {
 toast.error(isEl ? 'Αποτυχία φόρτωσης των προτύπων ειδοποιήσεων' : "Failed to load notification templates");
 } finally {
 setIsLoading(false);
 }
 };

 useEffect(() => {
 fetchTemplates();
 }, []);

 const handleUpdate = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!editingTemplate) return;

 try {
 setIsSaving(true);
 await notificationsAPI.updateTemplate(editingTemplate.id, editingTemplate);
 toast.success(isEl ? 'Το πρότυπο ενημερώθηκε επιτυχώς' : "Template updated successfully");
 setEditingTemplate(null);
 fetchTemplates();
 } catch (error) {
 toast.error(isEl ? 'Αποτυχία ενημέρωσης του προτύπου' : "Failed to update template");
 } finally {
 setIsSaving(false);
 }
 };

 const handleCreate = async (e: React.FormEvent) => {
 e.preventDefault();
 try {
 setIsSaving(true);
 await notificationsAPI.createTemplate(newTemplate);
 toast.success(isEl ? 'Το πρότυπο δημιουργήθηκε επιτυχώς' : "Template created successfully");
 setIsCreating(false);
 setNewTemplate({ trigger: 'APPOINTMENT_BOOKED', type: 'email', subject: '', content: '', isActive: true });
 fetchTemplates();
 } catch (error: any) {
 toast.error(error?.response?.data?.message || (isEl ? 'Αποτυχία δημιουργίας του προτύπου' : "Failed to create template"));
 } finally {
 setIsSaving(false);
 }
 };

 const handleReset = async () => {
 if (!(await confirmDialog({ message: isEl ? 'Είστε βέβαιοι ότι θέλετε να επαναφέρετε τα πρότυπα στις προεπιλογές; Τα προσαρμοσμένα πρότυπά σας δεν θα διαγραφούν, αλλά θα προστεθούν οι προεπιλογές που λείπουν.' : "Are you sure you want to reset templates to defaults? This will not delete your custom templates but will add missing defaults." }))) return;
 try {
 await notificationsAPI.resetDefaultTemplates();
 toast.success(isEl ? 'Η επαναφορά των προτύπων ολοκληρώθηκε επιτυχώς' : "Templates reset/seeded successfully");
 fetchTemplates();
 } catch (error) {
 toast.error(isEl ? 'Αποτυχία επαναφοράς των προτύπων' : "Failed to reset templates");
 }
 };

 const handleToggleActive = async (template: NotificationTemplate) => {
 try {
 const next = !template.isActive;
 await notificationsAPI.updateTemplate(template.id, { ...template, isActive: next });
 setTemplates((prev) => prev.map((t) => (t.id === template.id ? { ...t, isActive: next } : t)));
 toast.success(next ? (isEl ? 'Ενεργοποιήθηκε' : 'Enabled') : (isEl ? 'Απενεργοποιήθηκε' : 'Disabled'));
 } catch (error) {
 toast.error(isEl ? 'Αποτυχία ενημέρωσης κατάστασης' : 'Failed to update status');
 }
 };

 const getTriggerLabel = (trigger: string) => {
 const labels: Record<string, { el: string; en: string }> = {
 ACCOUNT_INVITATION: { el: 'Πρόσκληση Λογαριασμού (Ορισμός Κωδικού Πελάτη)', en: 'Account Invitation (Set Your Password – Client)' },
 STAFF_ACCOUNT_INVITATION: { el: 'Πρόσκληση Προσωπικού (Ορισμός Κωδικού)', en: 'Staff Account Invitation (Set Password)' },
 EMAIL_VERIFICATION: { el: 'Επιβεβαίωση Email', en: 'Email Verification' },
 PASSWORD_RESET: { el: 'Επαναφορά Κωδικού Πρόσβασης', en: 'Password Reset' },
 LOGIN_CODE: { el: 'Κωδικός Σύνδεσης (2FA)', en: 'Login Code (2FA)' },
 WEEKLY_CRM_REPORT: { el: 'Εβδομαδιαία Αναφορά CRM', en: 'Weekly CRM Report' },
 APPOINTMENT_BOOKED: { el: 'Κράτηση Ραντεβού', en: 'Appointment Booked' },
 APPOINTMENT_CONFIRMED: { el: 'Επιβεβαίωση Ραντεβού', en: 'Appointment Confirmed' },
 APPOINTMENT_RESCHEDULED: { el: 'Αλλαγή Ραντεβού', en: 'Appointment Rescheduled' },
 APPOINTMENT_CANCELED: { el: 'Ακύρωση Ραντεβού', en: 'Appointment Canceled' },
 APPOINTMENT_REMINDER: { el: 'Υπενθύμιση Ραντεβού (24 ώρες)', en: 'Appointment Reminder (24h)' },
 APPOINTMENT_REMINDER_SAME_DAY: { el: 'Υπενθύμιση Ραντεβού (Ίδια Ημέρα / 2 ώρες)', en: 'Appointment Reminder (Same Day / 2h)' },
 POST_VISIT_THANK_YOU: { el: 'Ευχαριστήριο μετά την Επίσκεψη', en: 'Post Visit Thank You' },
 REVIEW_REQUEST: { el: 'Αίτημα Αξιολόγησης', en: 'Review Request' },
 PAYMENT_RECEIPT: { el: 'Απόδειξη Πληρωμής', en: 'Payment Receipt' },
 REFUND_ISSUED: { el: 'Επιστροφή Χρημάτων', en: 'Refund Issued' },
 WELCOME_CREDENTIALS: { el: 'Καλωσόρισμα Λογαριασμού', en: 'Welcome Credentials' },
 CLINIC_NEW_APPOINTMENT: { el: 'Νέο Ραντεβού (Κλινική)', en: 'Clinic New Appointment' },
 CLINIC_APPOINTMENT_CANCELLED: { el: 'Ακύρωση Ραντεβού (Κλινική)', en: 'Clinic Appointment Cancelled' },
 ADMIN_ALERT: { el: 'Ειδοποίηση Διαχειριστή', en: 'Admin Alert' },
 TASK_REMINDER: { el: 'Υπενθύμιση Εργασίας', en: 'Task Reminder' },
 EXECUTION_NOTIFICATION: { el: 'Ειδοποίηση Εκτέλεσης', en: 'Execution Notification' },
 };
 if (labels[trigger]) return isEl ? labels[trigger].el : labels[trigger].en;
 return trigger.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, l => l.toUpperCase());
 };

 return (
 <div className="p-4 md:p-6 max-w-7xl mx-auto">
 <div className="flex flex-col gap-4 md:flex-row md:justify-between md:items-center mb-8">
 <div>
 <h1 className="text-2xl md:text-3xl font-bold text-gray-900">{isEl ? 'Ρυθμίσεις Ειδοποιήσεων' : 'Notification Settings'}</h1>
 <p className="text-gray-500 mt-1">{isEl ? 'Διαχείριση προτύπων και κανόνων ειδοποιήσεων email και push' : 'Manage email and push notification templates and rules'}</p>
 </div>
 <div className="flex flex-wrap gap-3">
 <button
 onClick={handleReset}
 className="flex items-center gap-2 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-semibold"
 >
 <RefreshCcw size={18} />
 {isEl ? 'Επαναφορά προεπιλογών' : 'Reset Defaults'}
 </button>
 <button
 onClick={() => setIsCreating(true)}
 className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors font-semibold shadow-sm"
 >
 <Plus size={18} />
 {isEl ? 'Δημιουργία ειδοποίησης' : 'Create Notification'}
 </button>
 </div>
 </div>

 <div className="grid grid-cols-1 gap-6">
 <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 flex gap-3 items-start mb-4">
 <Info className="text-blue-500 mt-0.5" size={20} />
 <div>
 <h4 className="font-semibold text-blue-900">{isEl ? 'Προσαρμογή Προτύπων' : 'Customizing Templates'}</h4>
 <p className="text-sm text-blue-800 mt-1">
 {isEl ? 'Μπορείτε να χρησιμοποιήσετε μεταβλητές όπως ' : 'You can use placeholders like '}<code className="bg-blue-100 px-1 rounded">{"{{name}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{customerName}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{date}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{clinic}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{link}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{phone}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{appointmentDate}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{appointmentTime}}"}</code>,{' '}
 <code className="bg-blue-100 px-1 rounded">{"{{clinicName}}"}</code>{isEl ? ' στα πρότυπά σας.' : ' in your templates.'}
 </p>
 </div>
 </div>

 {isLoading ? (
 <div className="flex justify-center py-12">
 <RefreshCcw className="animate-spin text-gray-400" size={32} />
 </div>
 ) : (
 <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="bg-gray-50 border-bottom border-gray-100">
 <th className="px-6 py-4 font-semibold text-gray-600 text-sm">{isEl ? 'Συνθήκη ενεργοποίησης' : 'Trigger'}</th>
 <th className="px-6 py-4 font-semibold text-gray-600 text-sm">{isEl ? 'Κανάλι' : 'Channel'}</th>
 <th className="px-6 py-4 font-semibold text-gray-600 text-sm">{isEl ? 'Θέμα / Τίτλος' : 'Subject / Title'}</th>
 <th className="px-6 py-4 font-semibold text-gray-600 text-sm">{isEl ? 'Κατάσταση' : 'Status'}</th>
 <th className="px-6 py-4 font-semibold text-gray-600 text-sm text-right">{isEl ? 'Ενέργειες' : 'Actions'}</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-gray-50">
 {templates.length === 0 && (
 <tr><td colSpan={5} className="text-center py-8 text-gray-400">{isEl ? 'Δεν βρέθηκαν εγγραφές' : 'No records found'}</td></tr>
 )}
 {templates.map((template) => (
 <tr key={template.id} className="hover:bg-gray-50 transition-colors">
 <td className="px-6 py-4">
 <span className="font-medium text-gray-900">{getTriggerLabel(template.trigger)}</span>
 </td>
 <td className="px-6 py-4">
 <div className="flex items-center gap-2">
 {template.type === 'email' ? (
 <Mail size={16} className="text-blue-500" />
 ) : (
 <Smartphone size={16} className="text-purple-500" />
 )}
 <span className="capitalize text-sm text-gray-600">{template.type}</span>
 </div>
 </td>
 <td className="px-6 py-4">
 <p className="text-sm text-gray-600 truncate max-w-md">{template.subject}</p>
 </td>
 <td className="px-6 py-4">
 <button
 type="button"
 onClick={() => handleToggleActive(template)}
 className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
 template.isActive
 ? 'bg-green-100 text-green-700 hover:bg-green-200'
 : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
 }`}
 title={isEl ? 'Κλικ για ενεργοποίηση/απενεργοποίηση' : 'Click to toggle ON/OFF'}
 >
 <span className={`w-2 h-2 rounded-full ${template.isActive ? 'bg-green-600' : 'bg-gray-400'}`} />
 {template.isActive ? (isEl ? 'ON · Ενεργό' : 'ON · Active') : (isEl ? 'OFF · Ανενεργό' : 'OFF · Inactive')}
 </button>
 </td>
 <td className="px-6 py-4 text-right">
 <button
 onClick={() => setEditingTemplate(template)}
 className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
 title={isEl ? 'Επεξεργασία' : 'Edit'}
 >
 <Edit2 size={18} />
 </button>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 </div>
 )}
 </div>

 {editingTemplate && (
 <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[10000] backdrop-blur-sm">
 <div className="bg-white rounded-2xl w-full max-w-2xl shadow-xl overflow-hidden max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-200">
 <div className="p-6 border-b border-gray-100 flex justify-between items-center">
 <h2 className="text-xl font-bold text-gray-900">{isEl ? 'Επεξεργασία Προτύπου: ' : 'Edit Template: '}{getTriggerLabel(editingTemplate.trigger)}</h2>
 <button onClick={() => setEditingTemplate(null)} className="text-gray-400 hover:text-gray-600">
 <X size={24} />
 </button>
 </div>
 <form onSubmit={handleUpdate} className="p-6 space-y-4">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">{isEl ? 'Συνθήκη ενεργοποίησης' : 'Trigger'}</label>
 <input
 type="text"
 value={getTriggerLabel(editingTemplate.trigger)}
 disabled
 className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-gray-500"
 />
 </div>
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">{isEl ? 'Κανάλι' : 'Channel'}</label>
 <input
 type="text"
 value={editingTemplate.type.toUpperCase()}
 disabled
 className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-gray-500"
 />
 </div>
 </div>

 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">
 {editingTemplate.type === 'email' ? (isEl ? 'Θέμα Email' : 'Email Subject') : (isEl ? 'Τίτλος Push' : 'Push Title')}
 </label>
 <input
 type="text"
 value={editingTemplate.subject}
 onChange={(e) => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
 className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all outline-none"
 placeholder={isEl ? 'Εισαγάγετε θέμα ή τίτλο' : 'Enter subject or title'}
 required
 />
 </div>

 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">{isEl ? 'Περιεχόμενο / Μήνυμα' : 'Content / Message'}</label>
 <textarea
 value={editingTemplate.content}
 onChange={(e) => setEditingTemplate({ ...editingTemplate, content: e.target.value })}
 className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all outline-none min-h-[150px]"
 placeholder={isEl ? 'Εισαγάγετε το περιεχόμενο του μηνύματος' : 'Enter message content'}
 required
 />
 </div>

 <div className="flex items-center gap-2">
 <input
 type="checkbox"
 id="isActive"
 checked={editingTemplate.isActive}
 onChange={(e) => setEditingTemplate({ ...editingTemplate, isActive: e.target.checked })}
 className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
 />
 <label htmlFor="isActive" className="text-sm font-medium text-gray-700">{isEl ? 'Ενεργό' : 'Active'}</label>
 </div>

 <div className="flex justify-end gap-3 pt-4">
 <button
 type="button"
 onClick={() => setEditingTemplate(null)}
 className="px-6 py-2 text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
 >
 {isEl ? 'Ακύρωση' : 'Cancel'}
 </button>
 <button
 type="submit"
 disabled={isSaving}
 className="flex items-center gap-2 px-8 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-all shadow-lg shadow-blue-200 active:scale-95 disabled:opacity-50"
 >
 {isSaving ? <RefreshCcw className="animate-spin" size={20} /> : <Save size={20} />}
 {isEl ? 'Αποθήκευση αλλαγών' : 'Save Changes'}
 </button>
 </div>
 </form>
 </div>
 </div>
 )}

 {isCreating && (
 <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[10000] backdrop-blur-sm animate-in fade-in duration-200">
 <div className="bg-white rounded-2xl w-full max-w-2xl shadow-xl overflow-hidden max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-200">
 <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
 <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
 <Plus className="text-blue-500" size={24} />
 {isEl ? 'Δημιουργία Νέας Ειδοποίησης' : 'Create New Notification Trigger'}
 </h2>
 <button 
 onClick={() => {
 setIsCreating(false);
 setNewTemplate({ trigger: 'APPOINTMENT_BOOKED', type: 'email', subject: '', content: '', isActive: true });
 }} 
 className="text-gray-400 hover:text-red-500 hover:bg-red-50 p-2 rounded-xl transition-colors"
 >
 <X size={20} />
 </button>
 </div>
 <form onSubmit={handleCreate} className="p-6 space-y-5">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-bold text-gray-700 mb-1">{isEl ? 'Συμβάν ενεργοποίησης' : 'Trigger Event'}</label>
 <select
 value={newTemplate.trigger}
 onChange={(e) => setNewTemplate({ ...newTemplate, trigger: e.target.value })}
 className="w-full px-4 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all outline-none"
 required
 >
 <option value="ACCOUNT_INVITATION">{getTriggerLabel('ACCOUNT_INVITATION')}</option>
 <option value="STAFF_ACCOUNT_INVITATION">{getTriggerLabel('STAFF_ACCOUNT_INVITATION')}</option>
 <option value="EMAIL_VERIFICATION">{getTriggerLabel('EMAIL_VERIFICATION')}</option>
 <option value="PASSWORD_RESET">{getTriggerLabel('PASSWORD_RESET')}</option>
 <option value="LOGIN_CODE">{getTriggerLabel('LOGIN_CODE')}</option>
 <option value="WEEKLY_CRM_REPORT">{getTriggerLabel('WEEKLY_CRM_REPORT')}</option>
 <option value="APPOINTMENT_BOOKED">{getTriggerLabel('APPOINTMENT_BOOKED')}</option>
 <option value="APPOINTMENT_CONFIRMED">{getTriggerLabel('APPOINTMENT_CONFIRMED')}</option>
 <option value="APPOINTMENT_RESCHEDULED">{getTriggerLabel('APPOINTMENT_RESCHEDULED')}</option>
 <option value="APPOINTMENT_CANCELED">{getTriggerLabel('APPOINTMENT_CANCELED')}</option>
 <option value="APPOINTMENT_REMINDER">{getTriggerLabel('APPOINTMENT_REMINDER')}</option>
 <option value="APPOINTMENT_REMINDER_SAME_DAY">{getTriggerLabel('APPOINTMENT_REMINDER_SAME_DAY')}</option>
 <option value="POST_VISIT_THANK_YOU">{getTriggerLabel('POST_VISIT_THANK_YOU')}</option>
 <option value="REVIEW_REQUEST">{getTriggerLabel('REVIEW_REQUEST')}</option>
 <option value="PAYMENT_RECEIPT">{getTriggerLabel('PAYMENT_RECEIPT')}</option>
 <option value="REFUND_ISSUED">{getTriggerLabel('REFUND_ISSUED')}</option>
 <option value="CLINIC_NEW_APPOINTMENT">{getTriggerLabel('CLINIC_NEW_APPOINTMENT')}</option>
 <option value="CLINIC_APPOINTMENT_CANCELLED">{getTriggerLabel('CLINIC_APPOINTMENT_CANCELLED')}</option>
 <option value="ADMIN_ALERT">{getTriggerLabel('ADMIN_ALERT')}</option>
 <option value="TASK_REMINDER">{getTriggerLabel('TASK_REMINDER')}</option>
 <option value="EXECUTION_NOTIFICATION">{getTriggerLabel('EXECUTION_NOTIFICATION')}</option>
 <option value="WELCOME_CREDENTIALS">{getTriggerLabel('WELCOME_CREDENTIALS')}</option>
 </select>
 </div>
 <div>
 <label className="block text-sm font-bold text-gray-700 mb-1">{isEl ? 'Κανάλι (Τύπος)' : 'Channel (Type)'}</label>
 <select
 value={newTemplate.type}
 onChange={(e) => setNewTemplate({ ...newTemplate, type: e.target.value as 'email' | 'push' })}
 className="w-full px-4 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all outline-none"
 required
 >
 <option value="email">Email</option>
 <option value="push">{isEl ? 'Ειδοποίηση Push' : 'Push Notification'}</option>
 </select>
 </div>
 </div>

 <div>
 <label className="block text-sm font-bold text-gray-700 mb-1">
 {newTemplate.type === 'email' ? (isEl ? 'Θέμα Email' : 'Email Subject') : (isEl ? 'Τίτλος Push' : 'Push Title')}
 </label>
 <input
 type="text"
 value={newTemplate.subject}
 onChange={(e) => setNewTemplate({ ...newTemplate, subject: e.target.value })}
 className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all outline-none"
 placeholder={isEl ? 'Εισαγάγετε θέμα ή τίτλο' : 'Enter subject or title'}
 required
 />
 </div>

 <div>
 <label className="block text-sm font-bold text-gray-700 mb-1">{isEl ? 'Περιεχόμενο / Μήνυμα' : 'Content / Message'}</label>
 <textarea
 value={newTemplate.content}
 onChange={(e) => setNewTemplate({ ...newTemplate, content: e.target.value })}
 className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all outline-none min-h-[150px]"
 placeholder={isEl ? 'Εισαγάγετε το περιεχόμενο του μηνύματος' : 'Enter message content'}
 required
 />
 </div>

 <div className="flex items-center gap-2 bg-gray-50 p-3 rounded-xl border border-gray-100">
 <input
 type="checkbox"
 id="newIsActive"
 checked={newTemplate.isActive}
 onChange={(e) => setNewTemplate({ ...newTemplate, isActive: e.target.checked })}
 className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
 />
 <label htmlFor="newIsActive" className="text-sm font-bold text-gray-700">{isEl ? 'Άμεση ενεργοποίηση της ειδοποίησης' : 'Enable notification immediately'}</label>
 </div>

 <div className="flex justify-end gap-3 pt-4 border-t border-gray-100 mt-6">
 <button
 type="button"
 onClick={() => setIsCreating(false)}
 className="px-6 py-2 text-gray-600 hover:bg-gray-100 rounded-xl transition-colors font-semibold"
 >
 {isEl ? 'Ακύρωση' : 'Cancel'}
 </button>
 <button
 type="submit"
 disabled={isSaving}
 className="flex items-center gap-2 px-8 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-all shadow-lg shadow-blue-200 active:scale-95 disabled:opacity-50"
 >
 {isSaving ? <RefreshCcw className="animate-spin" size={20} /> : <Plus size={20} />}
 {isEl ? 'Δημιουργία' : 'Create'}
 </button>
 </div>
 </form>
 </div>
 </div>
 )}
 </div>
 );
};

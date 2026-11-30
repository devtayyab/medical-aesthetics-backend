import React, { useEffect, useState } from 'react';
import { Euro, Download, RotateCcw, XCircle, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchPaymentsLedger, fetchAdminClinics, fetchUsers } from '@/store/slices/adminSlice';
import { adminAPI } from '@/services/api';
import type { AppDispatch, RootState } from '@/store';
import { format } from 'date-fns';
import { toast } from 'react-hot-toast';
import { promptDialog } from '@/components/molecules/ConfirmDialog';

export const Payments: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
 const { paymentsLedger, clinics, users, isLoading } = useSelector((state: RootState) => state.admin);

 const [filters, setFilters] = useState({
 clinicId: '',
 providerId: '',
 salespersonId: '',
 date: '',
 method: '',
 limit: 50,
 offset: 0
 });

 const [isActioning, setIsActioning] = useState<string | null>(null);
 const [showManualModal, setShowManualModal] = useState(false);
 const [manualForm, setManualForm] = useState({
 amount: '',
 method: 'cash',
 type: 'payment',
 notes: '',
 clinicId: '',
 clientId: '',
 appointmentId: '',
 providerId: '',
 salespersonId: '',
 });
 const [isSubmitting, setIsSubmitting] = useState(false);
 const [clientSearch, setClientSearch] = useState('');
 const [clientOptions, setClientOptions] = useState<any[]>([]);
 const [isSearchingClients, setIsSearchingClients] = useState(false);
 const [clientAppointments, setClientAppointments] = useState<any[]>([]);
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
  const tr = (el: string, en: string) => (isEl ? el : en);

 useEffect(() => {
 dispatch(fetchAdminClinics());
 dispatch(fetchUsers());
 }, [dispatch]);

 useEffect(() => {
 dispatch(fetchPaymentsLedger(filters));
 }, [dispatch, filters]);

 const doctors = users.filter(u => u.role === 'doctor');
 const salespeople = users.filter(u => u.role === 'salesperson');

 // Clients are searched server-side (all clients, not only the first page of users).
 useEffect(() => {
 if (!showManualModal) return;
 let cancelled = false;
 setIsSearchingClients(true);
 const t = setTimeout(async () => {
 try {
 const res = await adminAPI.searchPaymentClients(clientSearch, 50);
 if (!cancelled) setClientOptions(Array.isArray(res.data) ? res.data : []);
 } catch {
 if (!cancelled) setClientOptions([]);
 } finally {
 if (!cancelled) setIsSearchingClients(false);
 }
 }, 300);
 return () => { cancelled = true; clearTimeout(t); };
 }, [clientSearch, showManualModal]);

 // Appointments of the selected client, so the payment can be linked to one.
 useEffect(() => {
 if (!manualForm.clientId) { setClientAppointments([]); return; }
 let cancelled = false;
 adminAPI.getPaymentClientAppointments(manualForm.clientId)
 .then(res => { if (!cancelled) setClientAppointments(Array.isArray(res.data) ? res.data : []); })
 .catch(() => { if (!cancelled) setClientAppointments([]); });
 return () => { cancelled = true; };
 }, [manualForm.clientId]);

 const handleAppointmentSelect = (appointmentId: string) => {
 const apt = clientAppointments.find(a => a.id === appointmentId);
 setManualForm(p => ({
 ...p,
 appointmentId,
 clinicId: apt?.clinicId || p.clinicId,
 providerId: apt?.providerId || p.providerId,
 }));
 };

 const resetManualForm = () => {
 setManualForm({ amount: '', method: 'cash', type: 'payment', notes: '', clinicId: '', clientId: '', appointmentId: '', providerId: '', salespersonId: '' });
 setClientSearch('');
 setClientAppointments([]);
 };

 const handleFilterChange = (name: string, value: string) => {
 // Paging must not reset itself: only a real filter change resets offset to 0.
 setFilters(prev => name === 'offset'
 ? { ...prev, offset: Number(value) }
 : { ...prev, [name]: value, offset: 0 });
 };

 const handleExportCSV = () => {
 const transactions = (paymentsLedger as any)?.items || [];
 if (transactions.length === 0) {
 toast.error(tr('Δεν υπάρχουν συναλλαγές για εξαγωγή', 'No transactions to export'));
 return;
 }
 const headers = ['Date', 'Client', 'Provider', 'Type', 'Description', 'Method', 'Status', 'Amount'];
 const rows = transactions.map((txn: any) => [
 format(new Date(txn.createdAt), 'yyyy-MM-dd HH:mm'),
 txn.client ? `${txn.client.firstName} ${txn.client.lastName}` : 'Guest',
 txn.provider ? `${txn.provider.firstName} ${txn.provider.lastName}` : 'N/A',
 txn.type,
 txn.appointment?.service?.treatment?.name || txn.notes || '',
 txn.method,
 txn.status,
 `${txn.type === 'refund' || txn.type === 'void' ? '-' : ''}${Number(txn.amount).toFixed(2)}`
 ]);
 const csv = [headers, ...rows].map(r => r.map((c: any) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
 const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
 const url = URL.createObjectURL(blob);
 const link = document.createElement('a');
 link.href = url;
 link.download = `payments_${format(new Date(), 'yyyy-MM-dd')}.csv`;
 link.click();
 URL.revokeObjectURL(url);
 toast.success(tr('Η εξαγωγή CSV ολοκληρώθηκε επιτυχώς', 'CSV exported successfully'));
 };

 const handleManualSubmit = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!manualForm.amount || !manualForm.clinicId || !manualForm.clientId) {
 toast.error(isEl ? 'Συμπληρώστε πελάτη, ποσό και κλινική' : 'Please fill in client, amount, and clinic');
 return;
 }
 setIsSubmitting(true);
 try {
 await adminAPI.createManualPayment({
 amount: parseFloat(manualForm.amount),
 method: manualForm.method,
 notes: manualForm.notes,
 clinicId: manualForm.clinicId,
 clientId: manualForm.clientId,
 appointmentId: manualForm.appointmentId || undefined,
 providerId: manualForm.providerId || undefined,
 salespersonId: manualForm.salespersonId || undefined,
 });
 toast.success(tr('Η χειροκίνητη εγγραφή δημιουργήθηκε επιτυχώς', 'Manual record created successfully'));
 setShowManualModal(false);
 resetManualForm();
 dispatch(fetchPaymentsLedger(filters));
 } catch (err: any) {
 toast.error(err.response?.data?.message || tr('Αποτυχία δημιουργίας της εγγραφής', 'Failed to create record'));
 } finally {
 setIsSubmitting(false);
 }
 };

 const handleAction = async (id: string, action: 'refund' | 'void') => {
 const notes = await promptDialog({ message: isEl ? (action === 'refund' ? 'Εισαγάγετε τον λόγο της επιστροφής χρημάτων:' : 'Εισαγάγετε τον λόγο της ακύρωσης της συναλλαγής:') : `Enter reason for ${action}:`, danger: action === 'void' });
 if (notes === null) return;

 setIsActioning(id);
 try {
 if (action === 'refund') {
 await adminAPI.refundPayment(id, notes);
 toast.success(tr('Η επιστροφή χρημάτων ολοκληρώθηκε επιτυχώς', 'Refund processed successfully'));
 } else {
 await adminAPI.voidPayment(id, notes);
 toast.success(tr('Η πληρωμή ακυρώθηκε επιτυχώς', 'Payment voided successfully'));
 }
 dispatch(fetchPaymentsLedger(filters));
 } catch (err: any) {
 toast.error(err.response?.data?.message || (isEl ? (action === 'refund' ? 'Αποτυχία επιστροφής χρημάτων' : 'Αποτυχία ακύρωσης της συναλλαγής') : `Failed to ${action}`));
 } finally {
 setIsActioning(null);
 }
 };

 // Use items from ledger (assuming backend returns { items, total })
 const transactions = (paymentsLedger as any)?.items || [];
 const totalCount = (paymentsLedger as any)?.total || 0;
 // Net paid revenue (EUR) for the current filters, computed server-side with the shared definition.
 const netRevenue = Number((paymentsLedger as any)?.netRevenue || 0);

 return (
 <div className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 lg:px-8">
 <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
 <div>
 <h1 className="text-2xl md:text-3xl font-bold text-gray-900 tracking-tight">{isEl ? 'Πληρωμές & Οικονομική Διαχείριση' : 'Payments & Financial Control'}</h1>
 <p className="text-sm text-gray-500 mt-1">{isEl ? 'Έλεγχος συναλλαγών, διαχείριση επιστροφών και παρακολούθηση κύκλου εργασιών κλινικών' : 'Audit transactions, manage refunds, and track clinic turnover'}</p>
 <p className="text-sm font-bold text-gray-900 mt-2">{isEl ? 'Καθαρές εισπράξεις (EUR)' : 'Net paid (EUR)'}: €{netRevenue.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
 </div>
 <div className="flex flex-wrap gap-3">
 <button onClick={handleExportCSV} className="flex items-center gap-2 border border-gray-200 bg-white text-gray-700 px-4 py-2.5 font-semibold rounded-xl hover:bg-gray-50 shadow-sm transition-all text-sm">
 <Download className="w-4 h-4" /> {isEl ? 'Εξαγωγή CSV' : 'Export CSV'}
 </button>
 <button onClick={() => setShowManualModal(true)} className="flex items-center gap-2 bg-[#405C0B] text-white px-5 py-2.5 font-semibold rounded-xl hover:bg-[#304608] shadow-md transition-all text-sm">
 <Euro className="w-4 h-4" /> {isEl ? 'Νέα Χειροκίνητη Εγγραφή' : 'New Manual Record'}
 </button>
 </div>
 </div>

 {/* Manual Record Modal */}
 {showManualModal && (
 <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
 <div className="bg-white rounded-3xl shadow-2xl p-4 md:p-8 w-full max-w-md max-h-[90vh] overflow-y-auto">
 <h2 className="text-xl font-bold text-gray-900 mb-6">{isEl ? 'Νέα Χειροκίνητη Εγγραφή' : 'New Manual Record'}</h2>
 <form onSubmit={handleManualSubmit} className="space-y-4">
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{isEl ? 'Πελάτης *' : 'Client *'}</label>
 <input
 type="text"
 value={clientSearch}
 onChange={e => setClientSearch(e.target.value)}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none mb-2"
 placeholder={isEl ? 'Αναζήτηση με όνομα, email ή τηλέφωνο' : 'Search by name, email or phone'}
 />
 <select
 value={manualForm.clientId}
 onChange={e => setManualForm(p => ({ ...p, clientId: e.target.value, appointmentId: '' }))}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none"
 required
 >
 <option value="">
 {isSearchingClients
 ? (isEl ? 'Αναζήτηση...' : 'Searching...')
 : (isEl ? `Επιλέξτε Πελάτη (${clientOptions.length})` : `Select Client (${clientOptions.length})`)}
 </option>
 {clientOptions.map(u => (
 <option key={u.id} value={u.id}>{u.firstName} {u.lastName} ({u.email || u.phone || tr('Χωρίς στοιχεία επικοινωνίας', 'No Contact')})</option>
 ))}
 </select>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{isEl ? 'ΡΑΝΤΕΒΟΥ / ΘΕΡΑΠΕΙΑ' : 'Appointment / Treatment'}</label>
 <select
 value={manualForm.appointmentId}
 onChange={e => handleAppointmentSelect(e.target.value)}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none"
 disabled={!manualForm.clientId}
 >
 <option value="">{isEl ? 'Χωρίς σύνδεση με ραντεβού' : 'Not linked to an appointment'}</option>
 {clientAppointments.map(a => (
 <option key={a.id} value={a.id}>
 {a.startTime ? format(new Date(a.startTime), 'dd/MM/yyyy HH:mm') : ''} · {a.treatmentName || (isEl ? 'Θεραπεία' : 'Treatment')}
 {a.clinicName ? ` · ${a.clinicName}` : ''} · €{Number(a.amountPaid || 0).toFixed(2)} / €{Number(a.totalAmount || 0).toFixed(2)} · {a.status}
 </option>
 ))}
 </select>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{isEl ? 'Κλινική *' : 'Clinic *'}</label>
 <select
 value={manualForm.clinicId}
 onChange={e => setManualForm(p => ({ ...p, clinicId: e.target.value }))}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none"
 required
 >
 <option value="">{isEl ? 'Επιλέξτε Κλινική' : 'Select Clinic'}</option>
 {clinics.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
 </select>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{isEl ? 'Ποσό (€) *' : 'Amount (€) *'}</label>
 <input
 type="number"
 step="0.01"
 min="0"
 value={manualForm.amount}
 onChange={e => setManualForm(p => ({ ...p, amount: e.target.value }))}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none"
 placeholder="0.00"
 required
 />
 </div>
 <div className="grid grid-cols-1 gap-3">
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{isEl ? 'Μέθοδος' : 'Method'}</label>
 <select
 value={manualForm.method}
 onChange={e => setManualForm(p => ({ ...p, method: e.target.value }))}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none"
 >
 <option value="cash">{tr('Μετρητά', 'Cash')}</option>
 <option value="pos">{tr('POS / Κάρτα', 'POS / Card')}</option>
 <option value="bank_transfer">{isEl ? 'Τραπεζική μεταφορά' : 'Bank Transfer'}</option>
 <option value="viva_wallet">Viva Wallet</option>
 <option value="online_deposit">{tr('Ηλεκτρονική προκαταβολή', 'Online Deposit')}</option>
 </select>
 </div>
 </div>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{tr('Ιατρός / Πάροχος', 'Doctor / Provider')}</label>
 <select
 value={manualForm.providerId}
 onChange={e => setManualForm(p => ({ ...p, providerId: e.target.value }))}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none"
 >
 <option value="">{tr('Κανένας', 'None')}</option>
 {doctors.map(d => <option key={d.id} value={d.id}>{d.firstName} {d.lastName}</option>)}
 </select>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{tr('Πωλητής', 'Salesperson')}</label>
 <select
 value={manualForm.salespersonId}
 onChange={e => setManualForm(p => ({ ...p, salespersonId: e.target.value }))}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none"
 >
 <option value="">{tr('Κανένας', 'None')}</option>
 {salespeople.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
 </select>
 </div>
 </div>
 <div>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">{tr('Σημειώσεις / Περιγραφή', 'Notes / Description')}</label>
 <textarea
 value={manualForm.notes}
 onChange={e => setManualForm(p => ({ ...p, notes: e.target.value }))}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none resize-none"
 rows={3}
 placeholder={tr('Εισαγάγετε περιγραφή ή αιτιολογία...', 'Enter description or reason...')}
 />
 </div>
 <div className="flex gap-3 pt-2">
 <button type="button" onClick={() => { setShowManualModal(false); resetManualForm(); }} className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50">
 {tr('Ακύρωση', 'Cancel')}
 </button>
 <button type="submit" disabled={isSubmitting} className="flex-1 py-2.5 bg-[#405C0B] text-white rounded-xl text-sm font-semibold hover:bg-[#304608] disabled:opacity-60">
 {isSubmitting ? tr('Αποθήκευση...', 'Saving...') : tr('Αποθήκευση εγγραφής', 'Save Record')}
 </button>
 </div>
 </form>
 </div>
 </div>
 )}


 {/* Filters Bar */}
 <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 mb-6 flex flex-wrap gap-4 items-end">
 <div className="flex-1 min-w-[200px]">
 <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 ml-1">{tr('Κλινική', 'Clinic')}</label>
 <select
 value={filters.clinicId}
 onChange={(e) => handleFilterChange('clinicId', e.target.value)}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-[#405C0B] transition-all"
 >
 <option value="">{isEl ? 'Όλες οι Κλινικές' : 'All Clinics'}</option>
 {clinics.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
 </select>
 </div>
 <div className="flex-1 min-w-[200px]">
 <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 ml-1">{tr('Ιατρός / Πάροχος', 'Doctor / Provider')}</label>
 <select
 value={filters.providerId}
 onChange={(e) => handleFilterChange('providerId', e.target.value)}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-[#405C0B] transition-all"
 >
 <option value="">{tr('Όλοι οι Πάροχοι', 'All Providers')}</option>
 {doctors.map(d => <option key={d.id} value={d.id}>{d.firstName} {d.lastName}</option>)}
 </select>
 </div>
 <div className="flex-1 min-w-[200px]">
 <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 ml-1">{tr('Πωλητής', 'Salesperson')}</label>
 <select
 value={filters.salespersonId}
 onChange={(e) => handleFilterChange('salespersonId', e.target.value)}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-[#405C0B] transition-all"
 >
 <option value="">{tr('Όλοι οι Πωλητές', 'All Salespersons')}</option>
 {salespeople.map(s => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
 </select>
 </div>
 <div className="flex-1 min-w-[150px]">
 <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 ml-1">{tr('Μέθοδος', 'Method')}</label>
 <select
 value={filters.method}
 onChange={(e) => handleFilterChange('method', e.target.value)}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-[#405C0B] transition-all"
 >
 <option value="">{isEl ? 'Όλες οι Μέθοδοι' : 'All Methods'}</option>
 <option value="cash">{tr('Μετρητά', 'Cash')}</option>
 <option value="pos">{tr('POS / Κάρτα', 'POS / Card')}</option>
 <option value="bank_transfer">{isEl ? 'Τραπεζική μεταφορά' : 'Bank Transfer'}</option>
 <option value="viva_wallet">Viva Wallet</option>
 <option value="online_deposit">{tr('Ηλεκτρονική προκαταβολή', 'Online Deposit')}</option>
 </select>
 </div>
 <div className="flex-1 min-w-[150px]">
 <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 ml-1">{tr('Ημερομηνία', 'Date')}</label>
 <input
 type="date"
 value={filters.date}
 onChange={(e) => handleFilterChange('date', e.target.value)}
 className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-sm outline-none focus:ring-1 focus:ring-[#405C0B] transition-all"
 />
 </div>
 <button
 onClick={() => setFilters({ clinicId: '', providerId: '', salespersonId: '', date: '', method: '', limit: 50, offset: 0 })}
 className="h-[42px] px-4 bg-gray-100 text-gray-500 rounded-xl hover:bg-gray-200 transition-all text-sm font-medium"
 >
 {tr('Επαναφορά', 'Reset')}
 </button>
 </div>

 <div className="bg-white rounded-[24px] shadow-sm border border-gray-100 overflow-hidden">
 <div className="overflow-x-auto">
 <table className="min-w-full divide-y divide-gray-100">
 <thead className="bg-gray-50/50">
 <tr>
 <th className="px-6 py-4 text-left text-[11px] font-bold text-gray-400 uppercase tracking-wider">{tr('Ημερομηνία συναλλαγής', 'Transaction Date')}</th>
 <th className="px-6 py-4 text-left text-[11px] font-bold text-gray-400 uppercase tracking-wider">{tr('Πελάτης & Πάροχος', 'Client & Provider')}</th>
 <th className="px-6 py-4 text-left text-[11px] font-bold text-gray-400 uppercase tracking-wider">{tr('Τύπος / Περιγραφή', 'Type / Description')}</th>
 <th className="px-6 py-4 text-left text-[11px] font-bold text-gray-400 uppercase tracking-wider">{tr('Μέθοδος', 'Method')}</th>
 <th className="px-6 py-4 text-left text-[11px] font-bold text-gray-400 uppercase tracking-wider">{tr('Κατάσταση', 'Status')}</th>
 <th className="px-6 py-4 text-right text-[11px] font-bold text-gray-400 uppercase tracking-wider">{tr('Ποσό', 'Amount')}</th>
 <th className="px-6 py-4 text-center text-[11px] font-bold text-gray-400 uppercase tracking-wider">{tr('Ενέργειες', 'Actions')}</th>
 </tr>
 </thead>
 <tbody className="bg-white divide-y divide-gray-50">
 {isLoading ? (
 <tr>
 <td colSpan={7} className="px-6 py-20 text-center">
 <div className="flex flex-col items-center justify-center gap-3">
 <Loader2 className="w-8 h-8 text-[#405C0B] animate-spin" />
 <p className="text-gray-400 font-medium">{tr('Φόρτωση εγγραφών...', 'Loading ledger records...')}</p>
 </div>
 </td>
 </tr>
 ) : transactions.length > 0 ? (
 transactions.map((txn: any) => (
 <tr key={txn.id} className="hover:bg-gray-50/50 transition-colors group">
 <td className="px-6 py-5 whitespace-nowrap">
 <div className="text-sm font-bold text-gray-900">{format(new Date(txn.createdAt), 'dd/MM/yyyy')}</div>
 <div className="text-[11px] text-gray-400 font-medium font-mono uppercase">{format(new Date(txn.createdAt), 'HH:mm')}</div>
 </td>
 <td className="px-6 py-5">
 <div className="text-sm font-bold text-gray-900">
 {txn.client ? `${txn.client.firstName} ${txn.client.lastName}` : tr('Επισκέπτης', 'Guest')}
 </div>
 <div className="text-xs text-gray-500 font-medium">
 {tr('Από', 'By')}: {txn.provider ? `${txn.provider.firstName} ${txn.provider.lastName}` : tr('Δ/Υ', 'N/A')}
 </div>
 </td>
 <td className="px-6 py-5">
 <div className={`text-[10px] inline-flex font-black uppercase tracking-widest px-2 py-0.5 rounded-md mb-1 ${txn.type === 'refund' || txn.type === 'void' ? 'bg-orange-100 text-orange-700' : 'bg-blue-100 text-blue-700'
 }`}>
 {txn.type}
 </div>
 <div className="text-xs text-gray-600 font-medium max-w-[200px] truncate" title={txn.notes}>
 {txn.appointment?.service?.treatment?.name || txn.notes || tr('Χωρίς περιγραφή', 'No description')}
 </div>
 </td>
 <td className="px-6 py-5 whitespace-nowrap">
 <div className="flex items-center gap-2">
 <div className="size-2 rounded-full bg-gray-300"></div>
 <span className="text-xs font-bold text-gray-700 uppercase">{txn.method.replace('_', ' ')}</span>
 </div>
 {txn.transactionReference && (
 <div className="text-[10px] text-gray-400 mt-1 truncate max-w-[100px] font-mono">#{txn.transactionReference}</div>
 )}
 </td>
 <td className="px-6 py-5 whitespace-nowrap">
 <span className={`px-2.5 py-1 text-[10px] font-black uppercase rounded-full shadow-sm ${txn.status === 'completed'
 ? 'bg-green-100 text-green-700 shadow-green-100/50'
 : txn.status === 'refunded' || txn.status === 'voided'
 ? 'bg-orange-100 text-orange-700 shadow-orange-100/50'
 : 'bg-red-100 text-red-700 shadow-red-100/50'
 }`}>
 {txn.status}
 </span>
 </td>
 <td className={`px-6 py-5 whitespace-nowrap text-right font-black text-sm ${txn.type === 'refund' || txn.type === 'void' ? 'text-orange-600' : 'text-gray-900'
 }`}>
 {txn.type === 'refund' || txn.type === 'void' ? '-' : ''}€{Number(txn.amount).toFixed(2)}
 </td>
 <td className="px-6 py-5 whitespace-nowrap text-center">
 <div className="flex justify-center gap-2 transition-opacity">
 {txn.status === 'completed' && txn.type === 'payment' && (
 <>
 <button
 onClick={() => handleAction(txn.id, 'refund')}
 disabled={isActioning === txn.id}
 className="p-1.5 text-orange-600 hover:bg-orange-50 rounded-lg transition-all"
 title={tr('Επιστροφή χρημάτων συναλλαγής', 'Refund Transaction')}
 >
 {isActioning === txn.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
 </button>
 <button
 onClick={() => handleAction(txn.id, 'void')}
 disabled={isActioning === txn.id}
 className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-all"
 title={tr('Ακύρωση συναλλαγής', 'Void Transaction')}
 >
 {isActioning === txn.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
 </button>
 </>
 )}
 </div>
 </td>
 </tr>
 ))
 ) : (
 <tr>
 <td colSpan={7} className="px-6 py-20 text-center text-sm text-gray-500 border-none">
 <div className="flex flex-col items-center justify-center text-gray-400 font-medium h-full">
 <Euro className="w-12 h-12 mb-3 opacity-20 text-gray-400" />
 {tr('Δεν βρέθηκαν οικονομικές εγγραφές με αυτά τα φίλτρα.', 'No financial records found matching these filters.')}
 </div>
 </td>
 </tr>
 )}
 </tbody>
 </table>
 </div>

 {/* Pagination Placeholder */}
 {totalCount > filters.limit && (
 <div className="px-4 md:px-6 py-4 bg-gray-50/50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
 <p className="text-xs text-gray-500 font-medium">{tr('Εμφάνιση', 'Showing')} {filters.offset + 1} {tr('έως', 'to')} {Math.min(filters.offset + filters.limit, totalCount)} {tr('από', 'of')} {totalCount} {tr('συναλλαγές', 'transactions')}</p>
 <div className="flex gap-2">
 <button
 onClick={() => handleFilterChange('offset', (filters.offset - filters.limit).toString())}
 disabled={filters.offset === 0}
 className="p-2 border border-gray-200 rounded-lg bg-white disabled:opacity-50"
 >
 <ChevronLeft className="w-4 h-4" />
 </button>
 <button
 onClick={() => handleFilterChange('offset', (filters.offset + filters.limit).toString())}
 disabled={filters.offset + filters.limit >= totalCount}
 className="p-2 border border-gray-200 rounded-lg bg-white disabled:opacity-50"
 >
 <ChevronRight className="w-4 h-4" />
 </button>
 </div>
 </div>
 )}
 </div>
 </div>
 );
};

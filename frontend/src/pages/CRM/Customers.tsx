import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLanguage } from '@/hooks/useLanguage';
import { confirmDialog } from '@/components/molecules/ConfirmDialog';
import { useNavigate, Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { useDispatch, useSelector } from 'react-redux';
import {
 Search,
 Filter,
 Plus,
 Phone,
 Mail,
 Users,
 X,
 ArrowRight,
 Trash2,
 Calendar,
 Clock,
 UserCheck,
 FileText,
 RotateCcw,
 Sparkles,
 Check
} from 'lucide-react';
import { Button } from '@/components/atoms/Button/Button';
import { Input } from '@/components/atoms/Input/Input';
import { PhoneInput } from '@/components/atoms/PhoneInput/PhoneInput';
import { Select } from '@/components/atoms/Select/Select';
import { Badge } from '@/components/atoms/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/molecules/Card/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/molecules/Table/Table';
import { OneCustomerDetail } from '@/pages/CRM/OneCustomerDetail';
import {
 fetchLeads,
 createLead,
 updateLead,
 deleteLead,
 setLeadFilters,
 fetchSalespersons,
 fetchLeadStats
} from '@/store/slices/crmSlice';
import type { RootState, AppDispatch } from '@/store';
import type { Lead } from '@/types/crm.types';

export const Customers: React.FC = () => {
 const navigate = useNavigate();
 const dispatch = useDispatch<AppDispatch>();
 const { leads, leadsPage, leadFilters, isLoading, salespersons, stats } = useSelector((state: RootState) => state.crm);
 const { user } = useSelector((state: RootState) => state.auth);
 const { isGreek } = useLanguage();

 const [searchTerm, setSearchTerm] = useState('');
 const [showFilters, setShowFilters] = useState(false);
 const [showCreateForm, setShowCreateForm] = useState(false);
 const [selectedLeads, setSelectedLeads] = useState<string[]>([]);
 const [selectedCustomer, setSelectedCustomer] = useState<Lead | null>(null);
 const [showModal, setShowModal] = useState(false);
 const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

 // Pagination state
 const [currentPage, setCurrentPage] = useState(1);
 const [customersPerPage, setCustomersPerPage] = useState(50);

 // Initial form state
 const initialFormState = {
 source:"manual",
 firstName:"",
 lastName:"",
 email:"",
 phone:"",
 status:"converted",
 notes:"",
 assignedSalesId: user?.id || null,
 metadata: {},
 estimatedValue: 0,
 };
 const [formData, setFormData] = useState(initialFormState);

 useEffect(() => {
 dispatch(fetchSalespersons());
 dispatch(fetchLeadStats({}));
 }, [dispatch]);

 // Converted customers are paged on the server (QA NEW-2): one page per request.
 const reloadCustomers = () =>
 dispatch(fetchLeads({ ...leadFilters, status: 'converted', page: currentPage, limit: customersPerPage, withTotal: 'true' }));

 useEffect(() => {
 reloadCustomers();
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [dispatch, leadFilters, currentPage, customersPerPage]);

 // Handlers
 const handleFilterChange = (key: string, value: string | string[]) => {
 dispatch(setLeadFilters({ ...leadFilters, [key]: value }));
 };

 const handleSearch = () => {
 dispatch(setLeadFilters({
 ...leadFilters,
 search: searchTerm,
 page: 1
 }));
 };

 // Real-time search with debounce
 useEffect(() => {
 const timer = setTimeout(() => {
 if (searchTerm !== leadFilters.search) {
 handleSearch();
 }
 }, 500);
 return () => clearTimeout(timer);
 }, [searchTerm]);

 // Reset pagination on filters change
 useEffect(() => {
 setCurrentPage(1);
 }, [searchTerm, leadFilters]);

 const handleCreateCustomer = async () => {
 if (!formData.firstName || !formData.lastName || !formData.phone) {
 toast.error(isGreek ? 'Το όνομα, το επώνυμο και το κινητό είναι υποχρεωτικά' : 'First Name, Last Name, and Phone Number are required');
 return;
 }
 try {
 const payload = { ...formData };
 if (!payload.email || payload.email.trim() ==="") {
 delete (payload as any).email;
 }
 await dispatch(createLead(payload)).unwrap();
 setShowCreateForm(false);
 setFormData(initialFormState);
 toast.success(isGreek ? 'Ο πελάτης προστέθηκε' : 'Customer added');
 reloadCustomers();
 } catch (error: any) {
 console.error('Failed to create customer:', error);
 toast.error(error?.response?.data?.message || error?.message || (isGreek ? 'Η προσθήκη πελάτη απέτυχε' : 'Failed to add customer'));
 }
 };

 const handleEditCustomer = (lead: Lead) => {
 setEditingLead(lead);
 setShowModal(true);
 };

 const handleSaveEdit = async () => {
 if (!editingLead) return;
 try {
 const updates = {
 firstName: editingLead.firstName,
 lastName: editingLead.lastName,
 email: editingLead.email,
 phone: editingLead.phone,
 status: editingLead.status,
 source: editingLead.source,
 };
 await dispatch(updateLead({ id: editingLead.id, updates })).unwrap();
 setShowModal(false);
 setEditingLead(null);
 reloadCustomers();
 toast.success(isGreek ? 'Οι αλλαγές αποθηκεύτηκαν' : 'Changes saved');
 } catch (error: any) {
 console.error("Update failed:", error);
 toast.error(error?.response?.data?.message || (error?.message && !/status code/i.test(error.message) ? error.message : '') || (isGreek ? 'Η αποθήκευση απέτυχε' : 'Failed to save changes'));
 }
 };

 const handleDeleteCustomer = async (id: string, name: string) => {
 if (!(await confirmDialog({ message: `Delete 1 lead permanently? (${name})`, danger: true }))) return;
 try {
 await dispatch(deleteLead(id)).unwrap();
 reloadCustomers();
 } catch (error) {
 console.error("Delete failed:", error);
 toast.error("Failed to delete customer.");
 }
 };

 const handleBulkDelete = async () => {
 if (!(await confirmDialog({ message: `Delete ${selectedLeads.length} lead${selectedLeads.length === 1 ? '' : 's'} permanently?`, danger: true }))) return;
 try {
 await Promise.all(selectedLeads.map(id => dispatch(deleteLead(id)).unwrap()));
 setSelectedLeads([]);
 reloadCustomers();
 } catch (error) {
 console.error("Bulk delete failed:", error);
 toast.error("Failed to delete some records.");
 }
 };

 // UI Helpers
 const formatDate = (dateString: string) => {
 return new Date(dateString).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
 };

 const isAdmin = user?.role === 'admin' || user?.role === 'SUPER_ADMIN';

 if (selectedCustomer) {
 return (
 <div className="space-y-6">
 <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
 <Button variant="ghost" onClick={() => setSelectedCustomer(null)} className="flex items-center gap-2 font-bold text-slate-600">
 <ArrowRight className="w-4 h-4 rotate-180" /> Back to Customers
 </Button>
 <div className="flex items-center gap-2">
 <Badge className="bg-emerald-50 text-emerald-600 border-emerald-100 font-bold px-3 py-1">{isGreek ? 'Ενεργός πελάτης' : 'Active Customer'}</Badge>
 </div>
 </div>
 <OneCustomerDetail SelectedCustomer={selectedCustomer} />
 </div>
 );
 }

 return (
 <div className="space-y-6 max-w-full mx-auto px-4 pb-10">
  {/* Search Header */}
  {/* Row 1: Title + Action Buttons */}
  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
    <div>
      <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2">
        {isGreek ? 'Βάση πελατών' : 'Customer Database'}
            <Badge className="bg-[#CBFF38] text-slate-900 border-[#b3d81b] px-3 py-1 rounded-xl text-xs font-black shadow-xs">
              {stats?.converted ?? leads.filter(l => l.status === 'converted').length} {isGreek ? 'Πελάτες από μετατροπή' : 'Converted Customers'}
            </Badge>
      </h1>
      <p className="text-gray-500 text-xs font-medium">{isGreek ? 'Διαχειριστείτε τους ενεργούς πελάτες σας και τις επικοινωνίες τους' : 'Manage your active clients and their interactions'}</p>
    </div>

    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        onClick={() => setShowFilters(!showFilters)}
        className={`h-10 text-[11px] font-bold border-gray-200 hover:bg-gray-50 transition-all ${showFilters ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-gray-600'}`}
      >
        <Filter className={`w-3.5 h-3.5 mr-1.5 ${showFilters ? 'text-white' : 'text-gray-400'}`} />
        {showFilters ? (isGreek ? 'Απόκρυψη φίλτρων' : 'Hide Filters') : (isGreek ? 'Εμφάνιση φίλτρων' : 'Show Filters')}
        {Object.keys(leadFilters).filter(k => leadFilters[k] !== undefined && leadFilters[k] !== '' && k !== 'search').length > 0 && (
          <span className="ml-1.5 px-1.5 py-0.5 bg-blue-500 text-white rounded-full text-[9px] min-w-[18px]">
            {Object.keys(leadFilters).filter(k => leadFilters[k] !== undefined && leadFilters[k] !== '' && k !== 'search').length}
          </span>
        )}
      </Button>
      <Button onClick={() => setShowCreateForm(true)} className="h-9 px-4 bg-slate-900 text-white hover:bg-slate-800 shadow-sm border-none rounded-xl font-bold text-[10px] transition-all hover:scale-[1.02] active:scale-[0.98]">
        <Plus className="w-3.5 h-3.5 mr-1.5" /> {isGreek ? 'Προσθήκη πελάτη' : 'Add Customer'}
      </Button>
    </div>
  </div>

  {/* Row 2: Full-width Search Bar with Smart Dropdown */}
  <div className="relative w-full" ref={searchRef}>
    <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400 pointer-events-none z-10" />
    <Input
      placeholder={isGreek ? 'Αναζήτηση με όνομα, email ή τηλέφωνο...' : 'Search by name, email or phone...'}
      value={searchTerm}
      onChange={(e) => setSearchTerm(e.target.value)}
      onFocus={() => setSearchFocused(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { handleSearch(); setSearchFocused(false); }
        if (e.key === 'Escape') setSearchFocused(false);
      }}
      className="h-12 pl-12 pr-4 text-sm bg-white border-gray-200 shadow-sm focus:ring-[#b3d81b] rounded-xl w-full"
    />
    {searchTerm && (
      <button
        onClick={() => { setSearchTerm(''); dispatch(setLeadFilters({ ...leadFilters, search: '' })); }}
        className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    )}

    {/* Smart Dropdown */}
    {searchFocused && (() => {
      const convertedLeads = leads.filter(l => l.status === 'converted');
      const q = searchTerm.trim().toLowerCase();
      const suggestions = q
        ? convertedLeads.filter(l => {
            const full = `${l.firstName ?? ''} ${l.lastName ?? ''} ${l.email ?? ''} ${l.phone ?? ''}`.toLowerCase();
            return full.includes(q);
          }).slice(0, 6)
        : convertedLeads.slice(0, 6); // recent 6 when empty

      return (
        <div className="absolute top-[calc(100%+6px)] left-0 right-0 z-50 bg-white border border-gray-200 rounded-2xl shadow-xl shadow-gray-200/60 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">

          {/* Quick Filters — shown only when empty */}
          {!q && (
            <div className="px-4 pt-3 pb-2 border-b border-gray-100">
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">{isGreek ? 'Γρήγορα φίλτρα' : 'Quick Filters'}</p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: '📞 Called Today', key: 'lastContactedFrom', value: new Date().toISOString().split('T')[0] },
                  { label: '⭐ VIP', key: 'tag', value: 'VIP' },
                ].map(chip => (
                  <button
                    key={chip.label}
                    onMouseDown={(e) => { e.preventDefault(); dispatch(setLeadFilters({ ...leadFilters, [chip.key]: chip.value })); setSearchFocused(false); }}
                    className="px-3 py-1 bg-gray-100 hover:bg-[#CBFF38] hover:text-slate-900 text-gray-600 text-[11px] font-semibold rounded-full transition-colors"
                  >
                    {isGreek && chip.key === 'lastContactedFrom' ? '📞 Κλήση σήμερα' : chip.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Suggestion Rows */}
          <div className="py-1">
            {suggestions.length === 0 && q && (
              <div className="px-4 py-5 text-center text-sm text-gray-400">
                {isGreek ? 'Δεν βρέθηκαν πελάτες για' : 'No customers found for'} &ldquo;<span className="font-semibold text-gray-600">{searchTerm}</span>&rdquo;
              </div>
            )}
            {!q && <p className="px-4 pt-2 pb-1 text-[10px] font-bold text-gray-400 uppercase tracking-widest">{isGreek ? 'Πρόσφατοι πελάτες' : 'Recent Customers'}</p>}
            {suggestions.map((lead) => {
              const name = `${lead.firstName ?? ''} ${lead.lastName ?? ''}`.trim() || lead.email || 'Unknown';
              const initials = name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2);
              return (
                <button
                  key={lead.id}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchTerm(name);
                    dispatch(setLeadFilters({ ...leadFilters, search: name }));
                    setSearchFocused(false);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 transition-colors text-left group"
                >
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#CBFF38] to-[#a8d020] flex items-center justify-center text-slate-900 text-xs font-black flex-shrink-0">
                    {initials}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800 truncate">{name}</p>
                    <p className="text-xs text-gray-400 truncate">{lead.email || lead.phone || ''}</p>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-gray-300 group-hover:text-gray-500 flex-shrink-0" />
                </button>
              );
            })}
          </div>

          {/* Search action footer */}
          {q && suggestions.length > 0 && (
            <div className="border-t border-gray-100 px-4 py-2">
              <button
                onMouseDown={(e) => { e.preventDefault(); handleSearch(); setSearchFocused(false); }}
                className="w-full text-center text-xs font-bold text-[#5a8a00] hover:text-[#3d6200] py-1 transition-colors"
              >
                {isGreek ? 'Δείτε όλα τα αποτελέσματα για' : 'See all results for'} &ldquo;{searchTerm}&rdquo; →
              </button>
            </div>
          )}
        </div>
      );
    })()}
  </div>

 {/* Filter Chips */}
 {Object.keys(leadFilters).some(k => leadFilters[k] !== undefined && leadFilters[k] !== '' && k !== 'search') && (
 <div className="flex flex-wrap gap-2 animate-in fade-in slide-in-from-top-2 duration-300">
 {Object.entries(leadFilters).map(([key, value]) => {
 if (!value || key === 'search') return null;
 let label = key;
 if (key === 'status') label = isGreek ? 'Κατάσταση' : 'Status';
 if (key === 'source') label = isGreek ? 'Πηγή' : 'Source';
 if (key === 'metaFormName') label = isGreek ? 'Φόρμα' : 'Form';
 if (key === 'submissionDateFrom') label = isGreek ? 'Δημιουργία από' : 'Created From';
 if (key === 'submissionDateTo') label = isGreek ? 'Δημιουργία έως' : 'Created To';
 if (key === 'lastContactedFrom') label = isGreek ? 'Τελευταία επικοινωνία από' : 'Last Contact From';
 if (key === 'lastContactedTo') label = isGreek ? 'Τελευταία επικοινωνία έως' : 'Last Contact To';
 const displayValue = Array.isArray(value)
 ? value.filter(Boolean).join(', ').toUpperCase()
 : String(value || '').toUpperCase();

 return (
 <Badge
 key={key}
 variant="secondary"
 className="pl-2 pr-1 py-1 h-7 flex items-center gap-1 bg-blue-50 text-blue-700 border-blue-100 font-medium text-[10px] rounded-lg"
 >
 <span className="opacity-60">{label}:</span> {displayValue}
 <button
 onClick={() => handleFilterChange(key, '')}
 className="ml-1 hover:bg-blue-100 rounded-full p-0.5 transition-colors"
 >
 <X className="w-3 h-3" />
 </button>
 </Badge>
 )
 })}
 <Button
 variant="ghost"
 size="sm"
 onClick={() => {
 dispatch(setLeadFilters({ status: 'converted' }));
 setSearchTerm('');
 }}
 className="h-7 px-2 text-[10px] font-bold text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
 >
 {isGreek ? 'Καθαρισμός όλων' : 'Clear All'}
 </Button>
 </div>
 )}

  {/* Filters Drawer-style */}
  {showFilters && (
    <div className="bg-white/95 backdrop-blur-xl border border-slate-200/80 rounded-3xl shadow-xl shadow-slate-200/50 overflow-hidden p-6 animate-in slide-in-from-top-3 duration-300">
      {/* Header inside Drawer */}
      <div className="flex items-center justify-between pb-5 mb-5 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-2xl bg-gradient-to-br from-[#CBFF38] to-[#b3d81b] text-slate-900 flex items-center justify-center font-black shadow-md shadow-[#CBFF38]/20">
            <Filter size={18} />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-900 tracking-tight">{isGreek ? 'Φίλτρα βάσης πελατών' : 'Filter Database'}</h3>
            <p className="text-xs font-semibold text-slate-400">{isGreek ? 'Ορίστε ημερομηνίες, φόρμες Meta ή αναθέσεις πωλητών' : 'Specify dates, Meta forms, or salesperson assignments'}</p>
          </div>
        </div>
        <button
          onClick={() => dispatch(setLeadFilters({ status: 'converted' }))}
          className="text-xs font-extrabold text-rose-500 hover:text-rose-600 hover:bg-rose-50 px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5"
        >
          <RotateCcw size={14} /> {isGreek ? 'Επαναφορά φίλτρων' : 'Reset Filters'}
        </button>
      </div>

      {/* Form Fields Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Column 1: Dropdowns */}
        <div className="space-y-4">
          <div>
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
              <FileText className="size-3.5 text-slate-400" /> {isGreek ? 'Όνομα φόρμας Meta' : 'Meta Form Name'}
            </label>
            <select
              value={Array.isArray(leadFilters.formNames) ? leadFilters.formNames[0] || '' : ''}
              onChange={(e) => handleFilterChange('formNames', e.target.value ? [e.target.value] : [])}
              className="w-full h-11 px-3.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-[#CBFF38] focus:ring-2 focus:ring-[#CBFF38]/20 transition-all cursor-pointer"
            >
              <option value="">{isGreek ? 'Όλες οι φόρμες' : 'All Forms'}</option>
              {Array.from(new Set(leads.map(l => (l as any).lastMetaFormName).filter(Boolean))).map((f, i) => (
                <option key={i} value={f as string}>{f as string}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
              <UserCheck className="size-3.5 text-slate-400" /> {isGreek ? 'Υπεύθυνος πωλητής' : 'Assigned Salesperson'}
            </label>
            <select
              value={leadFilters.assignedSalesId || ''}
              onChange={(e) => handleFilterChange('assignedSalesId', e.target.value)}
              className="w-full h-11 px-3.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-[#CBFF38] focus:ring-2 focus:ring-[#CBFF38]/20 transition-all cursor-pointer"
            >
              <option value="">{isGreek ? 'Όλοι οι πωλητές' : 'All Salespersons'}</option>
              {salespersons
                .filter(s => s.role?.toLowerCase() === 'salesperson')
                .map(s => (
                  <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>
                ))
              }
            </select>
          </div>
        </div>

        {/* Column 2: Submission Date Range */}
        <div className="space-y-2">
          <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
            <Calendar className="size-3.5 text-slate-400" /> {isGreek ? 'Ημερομηνία υποβολής (φόρμα Meta)' : 'Submission Date (Meta Form)'}
          </label>
          <div className="bg-slate-50/80 p-3 rounded-2xl border border-slate-100 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[10px] font-extrabold text-slate-400 block mb-1 uppercase tracking-wider">{isGreek ? 'Από' : 'From'}</span>
                <input
                  type="date"
                  value={leadFilters.submissionDateFrom || ''}
                  onChange={(e) => handleFilterChange('submissionDateFrom', e.target.value)}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-[#CBFF38]"
                />
              </div>
              <div>
                <span className="text-[10px] font-extrabold text-slate-400 block mb-1 uppercase tracking-wider">{isGreek ? 'Έως' : 'To'}</span>
                <input
                  type="date"
                  value={leadFilters.submissionDateTo || ''}
                  onChange={(e) => handleFilterChange('submissionDateTo', e.target.value)}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-[#CBFF38]"
                />
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                { label: 'Today', getValue: () => { const d = new Date().toISOString().split('T')[0]; return { from: d, to: d }; } },
                { label: 'Yesterday', getValue: () => { const d = new Date(Date.now() - 86400000).toISOString().split('T')[0]; return { from: d, to: d }; } },
                { label: 'Last 7 Days', getValue: () => { const to = new Date().toISOString().split('T')[0]; const from = new Date(Date.now() - 7 * 86400000).toISOString().split('T')[0]; return { from, to }; } },
                { label: 'Last 30 Days', getValue: () => { const to = new Date().toISOString().split('T')[0]; const from = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0]; return { from, to }; } },
              ].map(preset => {
                const { from, to } = preset.getValue();
                const isActive = leadFilters.submissionDateFrom === from && leadFilters.submissionDateTo === to;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      handleFilterChange('submissionDateFrom', from);
                      handleFilterChange('submissionDateTo', to);
                    }}
                    className={`text-[10px] font-extrabold px-3 py-1 rounded-lg transition-all ${
                      isActive
                        ? 'bg-slate-900 text-[#CBFF38] shadow-sm'
                        : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200/60'
                    }`}
                  >
                    {isGreek ? (({ 'Today': 'Σήμερα', 'Yesterday': 'Χθες', 'Last 7 Days': 'Τελευταίες 7 ημέρες', 'Last 30 Days': 'Τελευταίες 30 ημέρες' } as Record<string, string>)[preset.label] || preset.label) : preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Column 3: Last Contacted Date Range */}
        <div className="space-y-2">
          <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-2">
            <Clock className="size-3.5 text-slate-400" /> {isGreek ? 'Ημερομηνία τελευταίας επικοινωνίας' : 'Last Contacted Date'}
          </label>
          <div className="bg-slate-50/80 p-3 rounded-2xl border border-slate-100 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[10px] font-extrabold text-slate-400 block mb-1 uppercase tracking-wider">{isGreek ? 'Από' : 'From'}</span>
                <input
                  type="date"
                  value={leadFilters.lastContactedFrom || ''}
                  onChange={(e) => handleFilterChange('lastContactedFrom', e.target.value)}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-[#CBFF38]"
                />
              </div>
              <div>
                <span className="text-[10px] font-extrabold text-slate-400 block mb-1 uppercase tracking-wider">{isGreek ? 'Έως' : 'To'}</span>
                <input
                  type="date"
                  value={leadFilters.lastContactedTo || ''}
                  onChange={(e) => handleFilterChange('lastContactedTo', e.target.value)}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-[#CBFF38]"
                />
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                { label: 'Today', getValue: () => { const d = new Date().toISOString().split('T')[0]; return { from: d, to: d }; } },
                { label: 'Last 7 Days', getValue: () => { const to = new Date().toISOString().split('T')[0]; const from = new Date(Date.now() - 7 * 86400000).toISOString().split('T')[0]; return { from, to }; } },
              ].map(preset => {
                const { from, to } = preset.getValue();
                const isActive = leadFilters.lastContactedFrom === from && leadFilters.lastContactedTo === to;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      handleFilterChange('lastContactedFrom', from);
                      handleFilterChange('lastContactedTo', to);
                    }}
                    className={`text-[10px] font-extrabold px-3 py-1 rounded-lg transition-all ${
                      isActive
                        ? 'bg-slate-900 text-[#CBFF38] shadow-sm'
                        : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200/60'
                    }`}
                  >
                    {isGreek ? (({ 'Today': 'Σήμερα', 'Yesterday': 'Χθες', 'Last 7 Days': 'Τελευταίες 7 ημέρες', 'Last 30 Days': 'Τελευταίες 30 ημέρες' } as Record<string, string>)[preset.label] || preset.label) : preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Action Footer */}
      <div className="flex items-center justify-between mt-6 pt-4 border-t border-slate-100">
        <button
          onClick={() => dispatch(setLeadFilters({ status: 'converted' }))}
          className="text-xs font-bold text-slate-500 hover:text-slate-900 transition-colors"
        >
          {isGreek ? 'Καθαρισμός όλων των φίλτρων' : 'Clear All Filters'}
        </button>
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => setShowFilters(false)} className="h-10 px-5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl">
            {isGreek ? 'Κλείσιμο' : 'Close'}
          </Button>
          <Button size="sm" onClick={handleSearch} className="h-10 px-6 text-xs font-black bg-slate-900 text-white hover:bg-slate-800 rounded-xl shadow-lg shadow-slate-900/10 flex items-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition-all">
            <Sparkles size={14} className="text-[#CBFF38]" /> {isGreek ? 'Εφαρμογή φίλτρων' : 'Apply Filters'}
          </Button>
        </div>
      </div>
    </div>
  )}

 {/* Bulk Actions Bar */}
 {selectedLeads.length > 0 && isAdmin && (
 <div className="bg-slate-900 text-white px-6 py-4 rounded-2xl flex items-center justify-between shadow-xl animate-in fade-in slide-in-from-bottom-4 duration-300">
 <div className="flex items-center gap-4">
 <Badge className="bg-blue-500 text-white border-none px-2 py-1 font-bold">{selectedLeads.length} {isGreek ? 'επιλεγμένοι' : 'Selected'}</Badge>
 <span className="text-xs font-medium text-slate-300">{isGreek ? 'Εγγραφές έτοιμες για μαζική επεξεργασία' : 'Records ready for batch processing'}</span>
 </div>
 <div className="flex items-center gap-2">
 <Button
 variant="ghost"
 onClick={() => setSelectedLeads([])}
 className="text-white hover:bg-white/10 h-9 font-bold text-[10px]"
 >
 {isGreek ? 'Αποεπιλογή όλων' : 'Deselect All'}
 </Button>
 <Button
 onClick={handleBulkDelete}
 className="bg-red-500 hover:bg-red-600 text-white h-9 px-6 rounded-xl font-bold text-[10px] flex items-center gap-2 shadow-lg shadow-red-500/20"
 >
 <Trash2 className="w-3.5 h-3.5" /> {isGreek ? 'Διαγραφή επιλεγμένων' : 'Delete Selected'}
 </Button>
 </div>
 </div>
 )}

 {/* Table Section */}
 <Card className="border-none shadow-md overflow-hidden bg-white rounded-2xl">
 <CardContent className="p-0">
 {isLoading ? (
 <div className="p-8 text-center text-xs text-gray-500">{isGreek ? 'Φόρτωση πελατών...' : 'Loading customers...'}</div>
 ) : leads.filter(l => l.status === 'converted').length === 0 ? (
 <div className="p-8 text-center flex flex-col items-center justify-center text-gray-400">
 <Users className="w-8 h-8 mb-2 opacity-20" />
 <p className="text-xs">{isGreek ? 'Δεν βρέθηκαν εγγραφές.' : 'No records found.'}</p>
 </div>
 ) : (
 (() => {
 const currentCustomers = leads.filter(l => l.status === 'converted');
 const totalCustomers = leadsPage?.total ?? currentCustomers.length;
 const indexOfFirstCustomer = (currentPage - 1) * customersPerPage;
 const indexOfLastCustomer = indexOfFirstCustomer + currentCustomers.length;
 const totalPages = leadsPage?.totalPages ?? 1;

 return (
 <div className="flex flex-col">
 <Table>
 <TableHeader className="bg-gray-50/50">
 <TableRow className="h-10">
 <TableHead className="w-[40px] px-3">
 <input
 type="checkbox"
 checked={selectedLeads.length > 0 && currentCustomers.every(l => selectedLeads.includes(l.id))}
 onChange={(e) => {
 const currentPageIds = currentCustomers.map(l => l.id);
 if (e.target.checked) {
 setSelectedLeads([...new Set([...selectedLeads, ...currentPageIds])]);
 } else {
 setSelectedLeads(selectedLeads.filter(id => !currentPageIds.includes(id)));
 }
 }}
 className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
 />
 </TableHead>
 <TableHead className="text-[10px] uppercase font-bold tracking-wider px-3">{isGreek ? 'Πελάτης' : 'Customer'}</TableHead>
 <TableHead className="text-[10px] uppercase font-bold tracking-wider px-3">{isGreek ? 'Στοιχεία επικοινωνίας' : 'Contact Info'}</TableHead>
 <TableHead className="text-[10px] uppercase font-bold tracking-wider px-3">{isGreek ? 'Κατάσταση' : 'Status'}</TableHead>
 <TableHead className="text-[10px] uppercase font-bold tracking-wider px-3">{isGreek ? 'Δημιουργήθηκε' : 'Created'}</TableHead>
 <TableHead className="text-right text-[10px] uppercase font-bold tracking-wider px-3">{isGreek ? 'Ενέργειες' : 'Actions'}</TableHead>
 </TableRow>
 </TableHeader>
 <TableBody>
 {currentCustomers.map((lead) => (
 <TableRow key={lead.id} className="hover:bg-gray-50/80 transition-all duration-200 group border-b border-gray-50 last:border-0 h-10">
 <TableCell className="py-2 px-3 text-xs">
 <input
 type="checkbox"
 checked={selectedLeads.includes(lead.id)}
 onChange={(e) => {
 setSelectedLeads(e.target.checked
 ? [...selectedLeads, lead.id]
 : selectedLeads.filter(id => id !== lead.id)
 );
 }}
 className="rounded border-gray-300 text-primary focus:ring-primary h-3.5 w-3.5"
 />
 </TableCell>
 <TableCell className="py-2 px-3">
 <div className="flex items-center gap-3">
 <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-black text-xs uppercase shrink-0">
 {lead.firstName[0]}{lead.lastName[0]}
 </div>
 <div>
 <Link
 to={`/crm/customer/${lead.id}`}
 className="font-bold text-gray-900 text-xs hover:text-blue-600 hover:underline block"
 title={`${isGreek ? 'Προβολή πελάτη' : 'View Customer'}: ${lead.firstName} ${lead.lastName}`}
 >
 {lead.firstName} {lead.lastName}
 </Link>
 <div className="text-[9px] text-gray-400 font-mono tracking-tighter uppercase">
 ID: {lead.id.slice(0, 8)}
 </div>
 </div>
 </div>
 </TableCell>
 <TableCell className="py-2 px-3">
 <div className="space-y-0.5">
 <div className="flex items-center gap-1.5 text-xs text-gray-600 font-medium">
 <Mail className="h-3 w-3 text-gray-400" /> {lead.email}
 </div>
 {lead.phone && (
 <div className="flex items-center gap-1.5 text-xs text-gray-500">
 <Phone className="h-3 w-3 text-gray-400" /> {lead.phone}
 </div>
 )}
 </div>
 </TableCell>
 <TableCell className="py-2 px-3">
 <Badge className={`bg-emerald-50 text-emerald-700 border-emerald-100 border px-2 py-0.5 rounded-full capitalize font-bold text-[9px]`}>
 {isGreek && lead.status === 'converted' ? 'Πελάτης' : lead.status}
 </Badge>
 </TableCell>
 <TableCell className="py-2 px-3 text-gray-400 text-[10px] font-semibold">
 {formatDate(lead.createdAt)}
 </TableCell>
 <TableCell className="py-1 px-3 text-right">
 <div className="flex items-center justify-end gap-1">
 <Link
 to={`/crm/customer/${lead.id}`}
 className="h-8 px-3 text-[10px] font-bold text-blue-600 hover:bg-blue-50 inline-flex items-center rounded-lg transition-colors"
 title={isGreek ? 'Προβολή στοιχείων πελάτη' : 'View Customer Details'}
 >
 {isGreek ? 'Λεπτομέρειες' : 'View Details'} <ArrowRight className="w-3 h-3 ml-1" />
 </Link>
 {isAdmin && (
 <button
 onClick={() => handleDeleteCustomer(lead.id, `${lead.firstName} ${lead.lastName}`)}
 className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
 title={isGreek ? 'Διαγραφή πελάτη' : 'Delete Customer'}
 >
 <Trash2 className="w-3.5 h-3.5" />
 </button>
 )}
 </div>
 </TableCell>
 </TableRow>
 ))}
 </TableBody>
 </Table>

 {/* Pagination Controls */}
 {totalCustomers > 0 && (
 <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-white">
 <div className="flex items-center gap-2">
 <span className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">{isGreek ? 'Πελάτες ανά σελίδα:' : 'Customers per page:'}</span>
 <select
 value={customersPerPage}
 onChange={(e) => {
 setCustomersPerPage(Number(e.target.value));
 setCurrentPage(1);
 }}
 className="h-8 px-2 text-[11px] font-bold text-gray-900 border border-gray-200 rounded-lg focus:ring-[#CBFF38] focus:border-[#CBFF38] bg-white cursor-pointer"
 >
 <option value={25}>25</option>
 <option value={50}>50</option>
 <option value={100}>100</option>
 </select>
 <span className="text-[10px] text-gray-400 font-medium ml-4 uppercase tracking-widest hidden sm:inline">
 {isGreek ? 'Εμφάνιση' : 'Showing'} {indexOfFirstCustomer + 1} {isGreek ? 'έως' : 'to'} {indexOfLastCustomer} {isGreek ? 'από' : 'of'} {totalCustomers.toLocaleString()}
 </span>
 </div>
 <div className="flex items-center gap-1.5">
 <Button
 variant="outline"
 size="sm"
 onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
 disabled={currentPage === 1}
 className="h-8 px-3 text-[10px] font-bold uppercase tracking-widest border-gray-200 hover:bg-gray-50 text-gray-600 disabled:opacity-50"
 >
 {isGreek ? 'Προηγ.' : 'Prev'}
 </Button>
 <div className="flex items-center gap-1 mx-2 hidden sm:flex">
 {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
 let pageNum = i + 1;
 if (totalPages > 5 && currentPage > 3) {
 pageNum = currentPage - 2 + i;
 if (pageNum > totalPages) pageNum = totalPages - (4 - i);
 }
 return (
 <Button
 key={pageNum}
 variant="ghost"
 size="sm"
 onClick={() => setCurrentPage(pageNum)}
 className={`h-8 w-8 p-0 text-[11px] font-bold rounded-lg transition-all ${currentPage === pageNum ? 'bg-slate-900 text-[#CBFF38] shadow-md' : 'text-gray-500 hover:bg-gray-100'}`}
 >
 {pageNum}
 </Button>
 );
 })}
 </div>
 <Button
 variant="outline"
 size="sm"
 onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
 disabled={currentPage === totalPages}
 className="h-8 px-3 text-[10px] font-bold uppercase tracking-widest border-gray-200 hover:bg-gray-50 text-gray-600 disabled:opacity-50"
 >
 {isGreek ? 'Επόμ.' : 'Next'}
 </Button>
 </div>
 </div>
 )}
 </div>
 );
 })()
 )}
 </CardContent>
 </Card>

 {/* Edit Modal */}
 {showModal && editingLead && (
 <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-[99999] p-4 animate-in fade-in">
 <Card className="w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
 <CardHeader className="flex flex-row items-center justify-between border-b border-gray-100 pb-4">
 <CardTitle className="text-xl">Edit Record</CardTitle>
 <Button variant="ghost" size="icon" onClick={() => setShowModal(false)}><X className="w-4 h-4" /></Button>
 </CardHeader>
 <CardContent className="p-6 space-y-4">
 <div className="grid grid-cols-2 gap-4">
 <Input label="First Name" value={editingLead.firstName} onChange={(e) => setEditingLead({ ...editingLead, firstName: e.target.value })} />
 <Input label="Last Name" value={editingLead.lastName} onChange={(e) => setEditingLead({ ...editingLead, lastName: e.target.value })} />
 </div>
 <Input label="Email" value={editingLead.email} onChange={(e) => setEditingLead({ ...editingLead, email: e.target.value })} />
 <PhoneInput label="Phone" value={editingLead.phone || ''} onChange={(val) => setEditingLead({ ...editingLead, phone: val })} defaultCountry="GR" />
 </CardContent>
 <div className="p-4 border-t border-gray-100 flex justify-end gap-2 bg-gray-50 rounded-b-xl">
 <Button variant="outline" onClick={() => setShowModal(false)}>Cancel</Button>
 <Button variant="primary" onClick={handleSaveEdit}>Save Changes</Button>
 </div>
 </Card>
 </div>
 )}

 {/* Create Modal */}
 {showCreateForm && (
 <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md flex items-center justify-center z-[99999] p-4 animate-in fade-in">
 <Card className="w-full max-w-xl shadow-2xl border-0 overflow-hidden rounded-2xl max-h-[90vh] overflow-y-auto">
 <div className="px-8 py-6 border-b border-gray-100 bg-white flex items-center justify-between">
 <h2 className="text-xl font-bold text-gray-900">Add New Record</h2>
 <button onClick={() => setShowCreateForm(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
 </div>
 <div className="p-8 space-y-5">
 <div className="grid grid-cols-2 gap-4">
 <Input label="First Name" value={formData.firstName} onChange={(e) => setFormData({ ...formData, firstName: e.target.value })} required />
 <Input label="Last Name" value={formData.lastName} onChange={(e) => setFormData({ ...formData, lastName: e.target.value })} required />
 </div>
 <Input label="Email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
 <PhoneInput label="Phone" value={formData.phone} onChange={(val) => setFormData({ ...formData, phone: val })} required defaultCountry="GR" />
 </div>
 <div className="p-6 bg-gray-50 border-t flex justify-end gap-3">
 <Button variant="outline" onClick={() => setShowCreateForm(false)}>Cancel</Button>
 <Button variant="primary" onClick={handleCreateCustomer}>Save Customer</Button>
 </div>
 </Card>
 </div>
 )}
 </div>
 );
};

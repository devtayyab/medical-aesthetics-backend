import React, { useState, useEffect } from 'react';
import { confirmDialog } from "@/components/molecules/ConfirmDialog";
import { List, Plus, Edit2, Trash2, Search, Filter, Stethoscope, Tag as TagIcon, Building, Loader2 } from 'lucide-react';
import { adminSystemListsAPI } from '@/services/api';
import { toast } from 'react-hot-toast';
import { invalidateCategoryTree } from '@/hooks/useCategoryTree';
import { useLanguage } from '@/hooks/useLanguage';

interface Category {
 id: string;
 name: string;
 description: string;
}

interface Treatment {
 id: string;
 name: string;
 description: string;
 categoryRef: Category;
 categoryId: string;
}

export const SystemLists: React.FC = () => {
 const { isGreek } = useLanguage();
 const t = (el: string, en: string) => (isGreek ? el : en);
 const [activeTab, setActiveTab] = useState<'categories' | 'treatments'>('categories');
 const [categories, setCategories] = useState<Category[]>([]);
 const [treatments, setTreatments] = useState<Treatment[]>([]);
 const [isLoading, setIsLoading] = useState(true);
 const [isModalOpen, setIsModalOpen] = useState(false);
 const [editingItem, setEditingItem] = useState<any>(null);
 const [searchTerm, setSearchTerm] = useState('');

 useEffect(() => {
 fetchData();
 }, [activeTab]);

 const fetchData = async () => {
 try {
 setIsLoading(true);
 // Always refresh categories: the treatments modal needs an up-to-date category dropdown
 const [catRes, trRes] = await Promise.all([
 adminSystemListsAPI.getCategories(),
 activeTab === 'treatments' ? adminSystemListsAPI.getTreatments() : Promise.resolve(null),
 ]);
 setCategories(catRes.data);
 if (trRes) setTreatments(trRes.data);
 } catch (error) {
 toast.error(t('Αποτυχία φόρτωσης δεδομένων', 'Failed to load data'));
 } finally {
 setIsLoading(false);
 }
 };

 const [isSaving, setIsSaving] = useState(false);

 const handleCreateOrUpdate = async (e: React.FormEvent) => {
 e.preventDefault();
 if (isSaving) return;
 const formData = new FormData(e.target as HTMLFormElement);
 const data = Object.fromEntries(formData.entries());

 try {
 setIsSaving(true);
 if (activeTab === 'categories') {
 if (editingItem) {
 await adminSystemListsAPI.updateCategory(editingItem.id, data);
 toast.success(t('Η κατηγορία ενημερώθηκε', 'Category updated'));
 } else {
 await adminSystemListsAPI.createCategory(data);
 toast.success(t('Η κατηγορία δημιουργήθηκε', 'Category created'));
 }
 } else {
 if (editingItem) {
 await adminSystemListsAPI.updateTreatment(editingItem.id, data);
 toast.success(t('Η θεραπεία ενημερώθηκε', 'Treatment updated'));
 } else {
 await adminSystemListsAPI.createTreatment(data);
 toast.success(t('Η θεραπεία δημιουργήθηκε', 'Treatment created'));
 }
 }
 setIsModalOpen(false);
 setEditingItem(null);
 invalidateCategoryTree();
 fetchData();
 } catch (error) {
 toast.error(t('Η ενέργεια απέτυχε', 'Operation failed'));
 } finally {
 setIsSaving(false);
 }
 };

 const handleDelete = async (id: string) => {
 if (!(await confirmDialog({ message: t('Είστε βέβαιοι ότι θέλετε να διαγράψετε αυτή την εγγραφή;', 'Are you sure you want to delete this?'), danger: true }))) return;
 try {
 if (activeTab === 'categories') {
 await adminSystemListsAPI.deleteCategory(id);
 } else {
 await adminSystemListsAPI.deleteTreatment(id);
 }
 toast.success(t('Διαγράφηκε επιτυχώς', 'Deleted successfully'));
 invalidateCategoryTree();
 fetchData();
 } catch (error) {
 toast.error(t('Αποτυχία διαγραφής. Ενδέχεται να χρησιμοποιείται.', 'Failed to delete. It might be in use.'));
 }
 };

 const filteredData = activeTab === 'categories' 
 ? categories.filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()))
 : treatments.filter(t => t.name.toLowerCase().includes(searchTerm.toLowerCase()));

 return (
 <div className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 lg:px-8">
 <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
 <div>
 <h1 className="text-2xl md:text-3xl font-bold text-gray-900 flex items-center gap-3">
 {t('Λίστες συστήματος', 'System-wide Lists')}
 </h1>
 <p className="text-sm text-gray-500 mt-1">{t('Διαχείριση των κοινών λιστών επιλογής, του καταλόγου θεραπειών και των κατηγοριών θεραπειών', 'Manage global dropdowns, therapy catalogs, and treatment categories')}</p>
 </div>
 <button 
 onClick={() => { setEditingItem(null); setIsModalOpen(true); }}
 className="flex items-center gap-2 px-6 py-3 bg-[#CBFF38] text-gray-900 font-bold rounded-2xl shadow-lg shadow-[#CBFF38]/20 hover:scale-[1.02] transition-transform"
 >
 <Plus size={20} /> {activeTab === 'categories' ? t('Προσθήκη νέας κατηγορίας', 'Add New Category') : t('Προσθήκη νέας θεραπείας', 'Add New Therapy')}
 </button>
 </div>

 {/* Tabs */}
 <div className="flex items-center gap-2 bg-white/50 backdrop-blur-sm self-start p-1.5 rounded-2xl border border-gray-100 mb-8 w-fit max-w-full overflow-x-auto">
 <button
 onClick={() => setActiveTab('categories')}
 className={`flex items-center gap-2 px-4 md:px-6 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap transition-all ${activeTab === 'categories' ? 'bg-[#0B1120] text-white shadow-lg' : 'text-gray-500 hover:text-gray-900 hover:bg-white'}`}
 >
 <TagIcon size={18} /> {t('Κατηγορίες', 'Categories')}
 </button>
 <button
 onClick={() => setActiveTab('treatments')}
 className={`flex items-center gap-2 px-4 md:px-6 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap transition-all ${activeTab === 'treatments' ? 'bg-[#0B1120] text-white shadow-lg' : 'text-gray-500 hover:text-gray-900 hover:bg-white'}`}
 >
 <Stethoscope size={18} /> {t('Κατάλογος θεραπειών', 'Therapy Catalog')}
 </button>
 </div>

 {/* Filter Bar */}
 <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 mb-8 flex flex-col md:flex-row gap-4">
 <div className="relative flex-1">
 <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
 <input 
 type="text"
 placeholder={t('Αναζήτηση στη λίστα...', 'Search list...')}
 value={searchTerm}
 onChange={(e) => setSearchTerm(e.target.value)}
 className="w-full pl-12 pr-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#CBFF38] transition-all"
 />
 </div>
 <button className="flex items-center justify-center gap-2 px-6 py-3 bg-gray-50 text-gray-600 font-bold rounded-xl border border-gray-100">
 <Filter size={18} /> {t('Σύνθετο φίλτρο', 'Advanced Filter')}
 </button>
 </div>

 {/* Table Section */}
 <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
 {isLoading ? (
 <div className="flex flex-col items-center justify-center py-24 text-gray-400 gap-4">
 <Loader2 className="animate-spin text-[#CBFF38]" size={40} />
 <p className="font-medium">{t('Φόρτωση εγγραφών συστήματος...', 'Loading system records...')}</p>
 </div>
 ) : filteredData.length === 0 ? (
 <div className="py-24 text-center">
 <List className="w-16 h-16 text-gray-100 mx-auto mb-4" />
 <p className="text-gray-400 font-medium">{isGreek ? (activeTab === 'categories' ? 'Δεν βρέθηκαν αποτελέσματα στις κατηγορίες' : 'Δεν βρέθηκαν αποτελέσματα στις θεραπείες') : `No results found in ${activeTab}`}</p>
 </div>
 ) : (
 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="bg-gray-50 border-b border-gray-100">
 <th className="px-8 py-5 text-xs font-extrabold text-gray-500 uppercase tracking-wider">{t('Όνομα εγγραφής', 'Record Name')}</th>
 <th className="px-8 py-5 text-xs font-extrabold text-gray-500 uppercase tracking-wider">{t('Περιγραφή / Πληροφορίες', 'Description / Info')}</th>
 {activeTab === 'treatments' && <th className="px-8 py-5 text-xs font-extrabold text-gray-500 uppercase tracking-wider">{t('Κατηγορία', 'Category')}</th>}
 <th className="px-8 py-5 text-xs font-extrabold text-gray-500 uppercase tracking-wider text-right">{t('Ενέργειες', 'Actions')}</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-gray-50">
 {filteredData.map((item) => (
 <tr key={item.id} className="group hover:bg-gray-50/50 transition-colors">
 <td className="px-8 py-5">
 <div className="font-bold text-gray-900 group-hover:text-black transition-colors">{item.name}</div>
 <div className="text-[10px] font-mono text-gray-400 mt-1 uppercase tracking-tighter">ID: {item.id.split('-')[0]}</div>
 </td>
 <td className="px-8 py-5">
 <p className="text-sm text-gray-500 max-w-md line-clamp-2 leading-relaxed">
 {item.description || t('Δεν έχει δοθεί περιγραφή για αυτή την εγγραφή.', 'No description provided for this global record.')}
 </p>
 </td>
 {activeTab === 'treatments' && (
 <td className="px-8 py-5">
 <span className="px-3 py-1 bg-blue-50 text-blue-700 text-[10px] font-extrabold rounded-lg border border-blue-100">
 {((item as Treatment).categoryRef?.name) || t('Χωρίς κατηγορία', 'Uncategorized')}
 </span>
 </td>
 )}
 <td className="px-8 py-5 text-right">
 <div className="flex justify-end gap-2">
 <button 
 onClick={() => { setEditingItem(item); setIsModalOpen(true); }}
 className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
 title={t('Επεξεργασία', 'Edit')}
 >
 <Edit2 size={16} />
 </button>
 <button 
 onClick={() => handleDelete(item.id)}
 className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
 title={t('Διαγραφή', 'Delete')}
 >
 <Trash2 size={16} />
 </button>
 </div>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 )}
 </div>

 {/* Modal CRUD */}
 {isModalOpen && (
 <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
 <div className="bg-white rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-200">
 <div className="p-4 md:p-8 border-b border-gray-100 bg-[#0B1120] text-white">
 <h2 className="text-2xl font-bold">{isGreek
 ? `${editingItem ? 'Επεξεργασία' : 'Προσθήκη νέας'} ${activeTab === 'categories' ? 'κατηγορίας' : 'θεραπείας'}`
 : `${editingItem ? 'Edit Existing' : 'Add New'} ${activeTab === 'categories' ? 'Category' : 'Therapy'}`}</h2>
 <p className="text-sm text-gray-400 mt-1">{t('Οι αλλαγές εφαρμόζονται άμεσα σε όλες τις κλινικές', 'Updates will propagate across all clinics instantly')}</p>
 </div>

 <form onSubmit={handleCreateOrUpdate}>
 <div className="p-4 md:p-8 space-y-6">
 <div className="space-y-2">
 <label className="text-xs font-extrabold text-gray-500 uppercase tracking-widest pl-1">{t('Όνομα', 'Name')}</label>
 <input 
 name="name"
 required
 defaultValue={editingItem?.name}
 className="w-full px-5 py-4 bg-gray-50 border-2 border-transparent focus:border-[#CBFF38] focus:bg-white rounded-2xl transition-all outline-none font-bold"
 placeholder={t('Εισαγάγετε όνομα...', 'Enter name...')}
 />
 </div>

 <div className="space-y-2">
 <label className="text-xs font-extrabold text-gray-500 uppercase tracking-widest pl-1">{t('Περιγραφή', 'Description')}</label>
 <textarea 
 name="description"
 defaultValue={editingItem?.description}
 rows={4}
 className="w-full px-5 py-4 bg-gray-50 border-2 border-transparent focus:border-[#CBFF38] focus:bg-white rounded-2xl transition-all outline-none text-sm leading-relaxed"
 placeholder={t('Προσθέστε λεπτομέρειες για αυτή την εγγραφή...', 'Provide details for this list item...')}
 />
 </div>

 {activeTab === 'treatments' && (
 <div className="space-y-2">
 <label className="text-xs font-extrabold text-gray-500 uppercase tracking-widest pl-1">{t('Κατηγορία', 'Category')}</label>
 <select 
 name="categoryId"
 required
 defaultValue={editingItem?.categoryId}
 className="w-full px-5 py-4 bg-gray-50 border-2 border-transparent focus:border-[#CBFF38] focus:bg-white rounded-2xl transition-all outline-none font-bold"
 >
 <option value="">{t('Επιλέξτε κατηγορία', 'Select a category')}</option>
 {categories.map(cat => (
 <option key={cat.id} value={cat.id}>{cat.name}</option>
 ))}
 </select>
 </div>
 )}
 </div>

 <div className="p-4 md:p-8 md:pt-4 pt-4 bg-gray-50 flex flex-col sm:flex-row gap-3 md:gap-4">
 <button 
 type="button"
 onClick={() => setIsModalOpen(false)}
 className="flex-1 px-6 py-4 bg-white border-2 border-gray-200 text-gray-600 font-extrabold rounded-2xl hover:bg-gray-100 transition-all active:scale-95"
 >
 {t('Απόρριψη', 'Discard')}
 </button>
 <button
 type="submit"
 disabled={isSaving}
 className="flex-1 px-6 py-4 bg-[#CBFF38] text-gray-900 font-extrabold rounded-2xl shadow-xl shadow-[#CBFF38]/30 hover:shadow-[#CBFF38]/50 hover:-translate-y-0.5 transition-all active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
 >
 {isSaving ? t('Αποθήκευση…', 'Saving…') : t('Αποθήκευση εγγραφής', 'Save Global Record')}
 </button>
 </div>
 </form>
 </div>
 </div>
 )}
 </div>
 );
};

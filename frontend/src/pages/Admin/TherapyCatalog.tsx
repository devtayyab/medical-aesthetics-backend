import React, { useEffect, useState } from"react";
import { confirmDialog } from "@/components/molecules/ConfirmDialog";
import { adminAPI } from"@/services/api";
import {
 Tag,
 Plus,
 Search,
 Filter,
 Edit2,
 Trash2,
 Check,
 X,
 Image as ImageIcon,
 Info,
 MoreVertical,
 CheckCircle2,
 AlertCircle,
 Clock,
 Star
} from"lucide-react";
import { format } from "date-fns";
import { TreatmentStatus } from "@/types/clinic.types";
import { TreatmentApproval } from "./TreatmentApproval";
import { ServiceApproval } from "./ServiceApproval";
import { Button } from"@/components/atoms/Button/Button";
import ImageUpload from"@/components/atoms/ImageUpload";
import { toast } from"react-hot-toast";
import { invalidateCategoryTree } from"@/hooks/useCategoryTree";

import { getImageUrl } from "@/utils/imageUrl";

interface masterTreatment {
 id: string;
 name: string;
 shortDescription: string;
 fullDescription: string;
 category: string;
 categoryId: string;
 imageUrl?: string;
 priceLabel?: string | null;
 priceLabelEn?: string | null;
 bookAsTreatmentId?: string | null;
 isFeatured?: boolean;
 sortOrder?: number;
 status: 'pending' | 'approved' | 'rejected';
 isActive: boolean;
 createdAt: string;
 categoryRef?: { name: string };
 offerings?: Array<{ id: string; clinicId: string; price?: number | string; durationMinutes?: number; isActive: boolean }>;
}

interface Clinic {
 id: string;
 name: string;
}

interface masterCategory {
 id: string;
 name: string;
 description: string;
 icon?: string;
 parentId?: string | null;
 sortOrder?: number;
 status: 'pending' | 'approved' | 'rejected';
 isActive: boolean;
}

export const TherapyCatalog: React.FC = () => {
 const [activeTab, setActiveTab] = useState<'treatments' | 'categories' | 'approval'>('treatments');
 const [treatments, setTreatments] = useState<masterTreatment[]>([]);
 const [categories, setCategories] = useState<masterCategory[]>([]);
 const [pendingItems, setPendingItems] = useState<masterTreatment[]>([]);
 const [isLoading, setIsLoading] = useState(true);
 const [error, setError] = useState<string | null>(null);
 const [searchQuery, setSearchQuery] = useState("");
 const [clinics, setClinics] = useState<Clinic[]>([]);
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

 // Modal state
 const [isTreatmentModalOpen, setIsTreatmentModalOpen] = useState(false);
 const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
 const [editingItem, setEditingItem] = useState<any>(null);

 const [treatmentForm, setTreatmentForm] = useState<{
 name: string;
 categoryId: string;
 shortDescription: string;
 fullDescription: string;
 imageUrl: string;
 priceLabel: string;
 priceLabelEn: string;
 bookAsTreatmentId: string;
 isFeatured: boolean;
 isActive: boolean;
 clinicIds: string[];
 }>({
 name:"",
 categoryId:"",
 shortDescription:"",
 fullDescription:"",
 imageUrl:"",
 priceLabel:"",
 priceLabelEn:"",
 bookAsTreatmentId:"",
 isFeatured: false,
 isActive: true,
 clinicIds: []
 });

 const [clinicPricingMap, setClinicPricingMap] = useState<
 Record<string, { price: string; durationMinutes: string }>
 >({});
 const [bulkPriceInput, setBulkPriceInput] = useState("");
 const [bulkDurationInput, setBulkDurationInput] = useState("");

 const [categoryForm, setCategoryForm] = useState({
 name:"",
 description:"",
 icon:"",
 parentId:"",
 sortOrder: 0,
 isActive: true
 });

 const fetchData = async () => {
 setIsLoading(true);
 try {
 const [treatmentsRes, categoriesRes, pendingRes, clinicsRes] = await Promise.all([
 adminAPI.getMasterTreatments({ status: 'approved' }),
 adminAPI.getMasterCategories(),
 adminAPI.getPendingTreatments(),
 adminAPI.getClinics()
 ]);
 setTreatments(treatmentsRes.data || []);
 setCategories(categoriesRes.data || []);
 setPendingItems(pendingRes.data || []);
 setClinics(clinicsRes.data?.clinics || []);
 } catch (err: any) {
 setError("Failed to load catalog data");
 } finally {
 setIsLoading(false);
 }
 };

 useEffect(() => {
 fetchData();
 }, []);

 const [isSaving, setIsSaving] = useState(false);

 const resetForms = () => {
 setEditingItem(null);
 setTreatmentForm({ name:"", categoryId:"", shortDescription:"", fullDescription:"", imageUrl:"", priceLabel:"", priceLabelEn:"", bookAsTreatmentId:"", isFeatured: false, isActive: true, clinicIds: [] });
 setClinicPricingMap({});
 setBulkPriceInput("");
 setBulkDurationInput("");
 setCategoryForm({ name:"", description:"", icon:"", parentId:"", sortOrder: 0, isActive: true });
 };

 const handleCreateTreatment = async (e: React.FormEvent) => {
 e.preventDefault();
 if (isSaving) return;
 setIsSaving(true);
 try {
 const clinicPricing = treatmentForm.clinicIds.map((cId) => {
 const entry = clinicPricingMap[cId];
 const parsedPrice = entry?.price !== undefined && entry.price !== "" ? parseFloat(entry.price) : undefined;
 const parsedDuration = entry?.durationMinutes !== undefined && entry.durationMinutes !== "" ? parseInt(entry.durationMinutes, 10) : undefined;
 return {
 clinicId: cId,
 ...(parsedPrice !== undefined && Number.isFinite(parsedPrice) && parsedPrice >= 0 ? { price: parsedPrice } : {}),
 ...(parsedDuration !== undefined && Number.isFinite(parsedDuration) && parsedDuration >= 5 ? { durationMinutes: parsedDuration } : {}),
 };
 });
 const payload = { ...treatmentForm, clinicPricing };
 if (editingItem) {
 await adminAPI.updateMasterTreatment(editingItem.id, payload);
 } else {
 await adminAPI.createMasterTreatment(payload);
 }
 setIsTreatmentModalOpen(false);
 resetForms();
 toast.success(editingItem ?"Therapy updated" :"Therapy created");
 invalidateCategoryTree();
 fetchData();
 } catch (err: any) {
 toast.error(err.response?.data?.message ||"Operation failed");
 } finally {
 setIsSaving(false);
 }
 };

 const handleCreateCategory = async (e: React.FormEvent) => {
 e.preventDefault();
 if (isSaving) return;
 setIsSaving(true);
 try {
 // Send parentId only when a parent is chosen; null on edit clears it to top-level.
 const payload: any = { ...categoryForm, sortOrder: Number(categoryForm.sortOrder) || 0 };
 if (!payload.parentId) payload.parentId = editingItem ? null : undefined;
 if (editingItem) {
 await adminAPI.updateMasterCategory(editingItem.id, payload);
 } else {
 await adminAPI.createMasterCategory(payload);
 }
 setIsCategoryModalOpen(false);
 resetForms();
 toast.success(editingItem ?"Category updated" :"Category created");
 invalidateCategoryTree();
 fetchData();
 } catch (err: any) {
 toast.error(err.response?.data?.message ||"Operation failed");
 } finally {
 setIsSaving(false);
 }
 };

 const handleDeleteTreatment = async (id: string) => {
 if (!(await confirmDialog({ message: "Are you sure you want to delete this therapy? If it has historical booking records, it will be safely archived (deactivated) instead of hard-deleted to preserve history.", danger: true }))) return;
 try {
 await adminAPI.deleteMasterTreatment(id);
 toast.success("Therapy deleted");
 invalidateCategoryTree();
 fetchData();
 } catch (err: any) {
 toast.error(err.response?.data?.message ||"Failed to delete");
 }
 };

 const handleDeleteCategory = async (cat: masterCategory) => {
 if (!(await confirmDialog({ message: `Delete category"${cat.name}"? Any treatments in it will become uncategorised and can be re-assigned to another category later.`, danger: true }))) return;
 try {
 const res = await adminAPI.deleteMasterCategory(cat.id);
 const unmapped = res.data?.unmappedTreatments ?? 0;
 if (unmapped > 0) {
 toast(`Category deleted. ${unmapped} treatment(s) were unmapped — re-assign them from the Treatments tab.`, { icon: 'ℹ️' });
 } else {
 toast.success("Category deleted");
 }
 invalidateCategoryTree();
 fetchData();
 } catch (err: any) {
 toast.error(err.response?.data?.message ||"Failed to delete category");
 }
 };

 const handleSetStatus = async (id: string, status: string) => {
 try {
 await adminAPI.setTreatmentStatus(id, status);
 fetchData();
 } catch (err: any) {
 toast.error("Failed to update status");
 }
 };

 const openTreatmentModal = (item?: masterTreatment) => {
 setBulkPriceInput("");
 setBulkDurationInput("");
 if (item) {
 setEditingItem(item);
 // Keep ALL linked clinic offerings (including inactive/€0 placeholders) so editing does not drop them.
 const offerings = Array.isArray(item.offerings) ? item.offerings : [];
 const linkedClinicIds = Array.from(new Set(offerings.map((o: any) => o.clinicId).filter(Boolean)));
 const pricingInit: Record<string, { price: string; durationMinutes: string }> = {};
 offerings.forEach((o: any) => {
 if (!o?.clinicId) return;
 const numPrice = Number(o.price ?? 0);
 pricingInit[o.clinicId] = {
 price: numPrice > 0 ? String(numPrice) : "",
 durationMinutes: String(o.durationMinutes || 30),
 };
 });
 setClinicPricingMap(pricingInit);
 setTreatmentForm({
 name: item.name,
 categoryId: item.categoryId,
 shortDescription: item.shortDescription ||"",
 fullDescription: item.fullDescription ||"",
 imageUrl: item.imageUrl ||"",
 priceLabel: item.priceLabel ||"",
 priceLabelEn: item.priceLabelEn ||"",
 bookAsTreatmentId: item.bookAsTreatmentId ||"",
 isFeatured: !!item.isFeatured,
 isActive: item.isActive,
 clinicIds: linkedClinicIds
 });
 } else {
 setEditingItem(null);
 setClinicPricingMap({});
 setTreatmentForm({
 name:"",
 categoryId: categories[0]?.id ||"",
 shortDescription:"",
 fullDescription:"",
 imageUrl:"",
 priceLabel:"",
 priceLabelEn:"",
 bookAsTreatmentId:"",
 isFeatured: false,
 isActive: true,
 clinicIds: []
 });
 }
 setIsTreatmentModalOpen(true);
 };

 // Show inactive treatments too — they render with a "Draft" badge and must remain
 // visible so they can be found and re-activated (previously they vanished with no way back).
 const filteredTreatments = treatments
 .filter(t =>
 t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
 t.categoryRef?.name.toLowerCase().includes(searchQuery.toLowerCase())
 );

 // Category tree helpers (two levels: top-level categories + their subcategories)
 const topLevelCategories = categories.filter(c => !c.parentId);
 const subcategoriesOf = (parentId: string) => categories.filter(c => c.parentId === parentId);

 const handleToggleFeatured = async (t: masterTreatment) => {
 try {
 await adminAPI.updateMasterTreatment(t.id, { isFeatured: !t.isFeatured });
 fetchData();
 } catch (err: any) {
 toast.error(err.response?.data?.message ||"Failed to update featured status");
 }
 };

  const handleAutoConnect = async () => {
    try {
      if (!(await confirmDialog({ message: "This will automatically link unconnected treatments to categories based on name matching. Proceed?" }))) return;
      const res = await adminAPI.autoConnectCategories();
      toast.success(`Auto-connect complete. Updated ${res.data.updated} treatments.`);
      fetchData();
    } catch (err: any) {
      toast.error("Failed to auto-connect categories: " + (err.response?.data?.message || err.message));
    }
  };

 return (
 <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6 md:space-y-8">
 <div className="flex flex-col gap-4 md:flex-row md:justify-between md:items-end">
 <div>
 <h1 className="text-3xl md:text-4xl font-black text-gray-900 uppercase tracking-tighter leading-none">
 Therapy Catalog
 </h1>
 <p className="text-gray-500 uppercase text-xs font-bold tracking-widest mt-2 flex items-center gap-2">
 <Tag className="text-[#CBFF38]" size={14} /> {isEl ? 'Κεντρικός κατάλογος θεραπειών & διαχείριση κατηγοριών' : 'Master therapy catalog & category management'}
 </p>
 </div>
 <div className="flex flex-wrap gap-3">
  <button
  onClick={handleAutoConnect}
  className="flex items-center gap-2 px-4 md:px-6 py-3 bg-blue-100 text-blue-700 font-black rounded-2xl hover:bg-blue-200 transition-all shadow-lg shadow-blue-50 uppercase text-xs tracking-widest"
  >
  <Check size={16} /> {isEl ? 'Αυτόματη Σύνδεση' : 'Auto-Connect'}
  </button>
 <button
 onClick={() => openTreatmentModal()}
 className="flex items-center gap-2 px-4 md:px-6 py-3 bg-[#CBFF38] text-black font-black rounded-2xl hover:bg-lime-400 transition-all shadow-lg shadow-lime-100 uppercase text-xs tracking-widest"
 >
 <Plus size={16} /> {isEl ? 'Νέα Θεραπεία' : 'New Therapy'}
 </button>
 <button
 onClick={() => { setEditingItem(null); setCategoryForm({ name:"", description:"", icon:"", parentId:"", sortOrder: 0, isActive: true }); setIsCategoryModalOpen(true); }}
 className="flex items-center gap-2 px-4 md:px-6 py-3 bg-[#0B1120] text-white font-black rounded-2xl hover:bg-gray-800 transition-all shadow-lg shadow-gray-200 uppercase text-xs tracking-widest"
 >
 <Plus size={16} /> {isEl ? 'Νέα Κατηγορία' : 'New Category'}
 </button>
 </div>
 </div>

 {/* Tabs */}
 <div className="flex gap-1 bg-gray-100 p-1.5 rounded-2xl w-fit max-w-full overflow-x-auto">
  {(['treatments', 'categories', 'approval'] as const).map(tab => (
 <button
 key={tab}
 onClick={() => setActiveTab(tab)}
 className={`px-4 md:px-8 py-3 rounded-xl text-xs font-black uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === tab
 ?"bg-white text-gray-900 shadow-sm"
 :"text-gray-500 hover:text-gray-800"
 }`}
 >
 {tab === 'treatments' ? (isEl ? 'Θεραπείες' : 'Treatments') : tab === 'categories' ? (isEl ? 'Κατηγορίες' : 'Categories') : (isEl ? 'Εγκρίσεις' : 'Approvals')}
 {tab === 'approval' && pendingItems.length > 0 && (
 <span className="ml-2 bg-red-500 text-white px-2 py-0.5 rounded-full text-[10px]">
 {pendingItems.length}
 </span>
 )}
 </button>
 ))}
 </div>

 {error && <div className="p-4 bg-red-50 text-red-600 rounded-2xl font-bold uppercase text-xs tracking-widest border border-red-100">{error}</div>}

 {activeTab === 'treatments' && (
 <div className="space-y-6">
 <div className="relative group max-w-md">
 <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-[#CBFF38] transition-colors" size={18} />
 <input
 type="text"
 placeholder={isEl ? "Αναζήτηση θεραπειών με όνομα ή κατηγορία..." : "Search therapies by name or category..."}
 className="w-full pl-12 pr-4 py-4 bg-white border border-gray-100 rounded-3xl outline-none focus:ring-2 focus:ring-[#CBFF38] transition-all font-medium shadow-sm"
 value={searchQuery}
 onChange={(e) => setSearchQuery(e.target.value)}
 />
 </div>

 <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
 {filteredTreatments.map(t => (
 <div key={t.id} className="bg-white rounded-[32px] p-6 border border-gray-100 shadow-sm hover:shadow-xl transition-all group overflow-hidden relative">
 {!t.imageUrl && <div className="absolute top-0 right-0 w-24 h-24 bg-[#CBFF38]/10 rounded-bl-[64px] transition-all group-hover:scale-110 pointer-events-none" />}

 <div className="flex justify-between items-start mb-6">
 <div className="flex items-center gap-3">
 <div className="size-12 bg-gray-50 text-gray-800 rounded-2xl flex items-center justify-center border border-gray-100 group-hover:bg-[#CBFF38] group-hover:text-black transition-all overflow-hidden">
 {t.imageUrl ? <img src={getImageUrl(t.imageUrl)} alt={t.name} className="w-full h-full object-contain" /> : <ImageIcon size={20} />}
 </div>
 <div>
 <span className="text-[10px] font-black uppercase text-gray-400 tracking-widest">{t.categoryRef?.name || t.category}</span>
 <h3 className="font-black text-gray-900 uppercase tracking-tighter text-lg leading-tight group-hover:text-[#CBFF38] transition-colors line-clamp-1">{t.name}</h3>
 </div>
 </div>
 <div className="flex gap-1">
 <button
 onClick={() => handleToggleFeatured(t)}
 title={t.isFeatured ?"Remove from Top Treatments" :"Mark as Top Treatment"}
 className={`p-2 rounded-xl transition-all ${t.isFeatured ? 'text-amber-500 hover:bg-amber-50' : 'text-gray-300 hover:text-amber-500 hover:bg-amber-50'}`}
 >
 <Star size={16} fill={t.isFeatured ? 'currentColor' : 'none'} />
 </button>
 <button onClick={() => openTreatmentModal(t)} className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all"><Edit2 size={16} /></button>
 <button onClick={() => handleDeleteTreatment(t.id)} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"><Trash2 size={16} /></button>
 </div>
 </div>

 <p className="text-gray-500 text-sm line-clamp-2 mb-4 font-medium leading-relaxed border-l-2 border-gray-100 pl-4">
 {t.shortDescription ||"No description available."}
 </p>

 {(() => {
 const offers = Array.isArray(t.offerings) ? t.offerings : [];
 const prices = offers.map(o => Number(o.price)).filter(p => Number.isFinite(p) && p > 0);
 const minP = prices.length ? Math.min(...prices) : null;
 const maxP = prices.length ? Math.max(...prices) : null;
 const priceText = minP !== null
 ? (minP === maxP ? `€${minP}` : `€${minP}–€${maxP}`)
 : (isEl ? "Χωρίς τιμή" : "No price set");
 return (
 <button
 type="button"
 onClick={() => openTreatmentModal(t)}
 className="mb-4 inline-flex items-center gap-2 px-3 py-1.5 bg-gray-50 hover:bg-[#CBFF38]/20 border border-gray-100 rounded-xl text-[11px] font-black text-gray-800 transition-colors"
 title={isEl ? "Επεξεργασία τιμών κλινικών" : "Edit clinic prices"}
 >
 <span>{offers.length} {isEl ? "κλινικές" : offers.length === 1 ? "clinic" : "clinics"}</span>
 <span className="text-gray-300">•</span>
 <span className={minP !== null ? "text-gray-900" : "text-amber-600"}>{priceText}</span>
 </button>
 );
 })()}

 <div className="flex justify-between items-center pt-4 border-t border-gray-50">
 <div className="flex items-center gap-2">
 {t.isActive ? (
 <span className="flex items-center gap-1.5 px-3 py-1 bg-lime-50 text-lime-600 border border-lime-100 rounded-full text-[10px] font-black uppercase tracking-widest">
 <CheckCircle2 size={10} /> Published
 </span>
 ) : (
 <span className="flex items-center gap-1.5 px-3 py-1 bg-gray-50 text-gray-500 border border-gray-100 rounded-full text-[10px] font-black uppercase tracking-widest">
 <AlertCircle size={10} /> Draft
 </span>
 )}
 {t.isFeatured && (
 <span className="flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-600 border border-amber-100 rounded-full text-[10px] font-black uppercase tracking-widest">
 <Star size={10} fill="currentColor" /> Top
 </span>
 )}
 </div>
 <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">{format(new Date(t.createdAt),"MMM d, yyyy")}</span>
 </div>
 </div>
 ))}
 </div>
 </div>
 )}

 {activeTab === 'categories' && (
 <div className="space-y-6">
 {topLevelCategories.map(cat => {
 const subs = subcategoriesOf(cat.id);
 const editCat = (c: masterCategory) => { setEditingItem(c); setCategoryForm({ name: c.name, description: c.description ||"", icon: c.icon ||"", parentId: c.parentId ||"", sortOrder: Number(c.sortOrder) || 0, isActive: c.isActive }); setIsCategoryModalOpen(true); };
 return (
 <div key={cat.id} className="bg-white rounded-[28px] p-6 border border-gray-100 shadow-sm">
 <div className="flex justify-between items-start mb-2">
 <div className="flex items-center gap-3">
 <div className="size-10 bg-gray-50 rounded-xl flex items-center justify-center text-gray-800 font-black">
 {cat.icon || cat.name.charAt(0)}
 </div>
 <div>
 <h4 className="font-black text-gray-900 uppercase tracking-tight">{cat.name}</h4>
 <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{isEl ? 'Σειρά εμφάνισης' : 'Display order'}: {Number(cat.sortOrder) || 0}</p>
 <p className="text-xs text-gray-500 line-clamp-1">{cat.description ||"No description."}</p>
 </div>
 </div>
 <div className="flex gap-1">
 <button onClick={() => editCat(cat)} className="p-2 text-gray-400 hover:text-blue-600"><Edit2 size={14} /></button>
 <button onClick={() => handleDeleteCategory(cat)} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"><Trash2 size={14} /></button>
 </div>
 </div>

 {/* Subcategories */}
 <div className="mt-4 pl-13 flex flex-wrap gap-2">
 {subs.length === 0 ? (
 <span className="text-[10px] font-bold text-gray-300 uppercase tracking-widest">No subcategories</span>
 ) : subs.map(sub => (
 <span key={sub.id} className="group flex items-center gap-2 px-3 py-1.5 bg-gray-50 border border-gray-100 rounded-full text-xs font-black uppercase tracking-widest text-gray-700">
 {sub.icon ? <span>{sub.icon}</span> : null}
 {sub.name}
 <button onClick={() => editCat(sub)} className="text-gray-400 hover:text-blue-600"><Edit2 size={11} /></button>
 <button onClick={() => handleDeleteCategory(sub)} className="text-gray-400 hover:text-red-600"><Trash2 size={11} /></button>
 </span>
 ))}
 </div>
 </div>
 );
 })}
 </div>
 )}

 {activeTab === 'approval' && (
 <div className="space-y-6">
 {/* One approval flow: a clinic's new therapy + price is approved here, together. */}
 <ServiceApproval />
 {pendingItems.length > 0 && (
 <h3 className="text-sm font-black uppercase tracking-widest text-gray-500 px-1">
 {isEl ? 'Νέες θεραπείες χωρίς προσφορά κλινικής' : 'New therapies without a clinic offer'}
 </h3>
 )}
 {pendingItems.length === 0 ? null : (
 <div className="grid gap-6">
 {pendingItems.map(item => (
 <div key={item.id} className="bg-white rounded-[32px] p-4 md:p-8 border border-gray-100 shadow-sm flex flex-col md:flex-row gap-6 md:gap-8 relative overflow-hidden">
 <div className="absolute top-0 right-0 px-6 py-2 bg-amber-100 text-amber-700 font-black uppercase text-[10px] tracking-widest rounded-bl-3xl">Pending Request</div>

 <div className="md:w-64 space-y-4">
 <div className="size-24 bg-gray-50 rounded-3xl flex items-center justify-center border border-gray-100 shadow-inner overflow-hidden">
 {item.imageUrl ? <img src={getImageUrl(item.imageUrl)} alt={item.name} className="w-full h-full object-contain" /> : <ImageIcon size={32} className="text-gray-300" />}
 </div>
 <div>
 <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Suggested Category</p>
 <p className="text-sm font-black text-gray-900 uppercase">{item.categoryRef?.name || item.category}</p>
 </div>
 <div>
 <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Requested On</p>
 <p className="text-xs font-bold text-gray-600">{format(new Date(item.createdAt),"MMM d, yyyy")}</p>
 </div>
 </div>

 <div className="flex-1 space-y-6">
 <div>
 <h3 className="text-2xl md:text-3xl font-black text-gray-900 uppercase tracking-tighter mb-4">{item.name}</h3>
 <div className="grid gap-4">
 <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100">
 <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest mb-1">Short Summary</p>
 <p className="text-sm text-gray-700 font-medium">"{item.shortDescription || 'No summary provided.'}"</p>
 </div>
 <div>
 <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest mb-2">Full Description</p>
 <p className="text-sm text-gray-600 leading-relaxed bg-blue-50/50 border-l-4 border-blue-500 pl-4 py-2">
 {item.fullDescription || 'No full details provided.'}
 </p>
 </div>
 </div>
 </div>

 <div className="flex flex-col sm:flex-row gap-3 md:gap-4 pt-4">
 <button
 onClick={() => handleSetStatus(item.id, 'approved')}
 className="flex-1 h-16 bg-[#CBFF38] text-black font-black uppercase text-xs tracking-widest rounded-2xl hover:bg-lime-400 shadow-lg shadow-lime-100 flex items-center justify-center gap-2"
 >
 <Check size={18} /> Approve & Publish
 </button>
 <button
 onClick={() => handleSetStatus(item.id, 'rejected')}
 className="flex-1 h-16 border-2 border-gray-100 text-gray-400 font-black uppercase text-xs tracking-widest rounded-2xl hover:border-red-500 hover:text-red-500 hover:bg-red-50 transition-all flex items-center justify-center gap-2"
 >
 <X size={18} /> Reject Therapy
 </button>
 </div>
 </div>
 </div>
 ))}
 </div>
 )}
 </div>
 )}

 {/* Treatment Modal */}
 {isTreatmentModalOpen && (
 <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[10000]">
 <div className="bg-white rounded-[40px] shadow-2xl w-full max-w-2xl p-5 md:p-10 relative max-h-[90vh] overflow-y-auto">
 <button onClick={() => setIsTreatmentModalOpen(false)} className="absolute top-8 right-8 text-gray-400 hover:text-gray-900 p-2 hover:bg-gray-100 rounded-full transition-all">
 <X size={24} />
 </button>

 <div className="mb-8">
 <h3 className="text-3xl font-black text-gray-900 uppercase tracking-tighter">
 {editingItem ?"Edit Therapy Record" :"New Therapy Master"}
 </h3>
 <p className="text-gray-400 uppercase text-[10px] font-black tracking-widest mt-1">Master source of truth for services</p>
 </div>

 <form onSubmit={handleCreateTreatment} className="space-y-6">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-6">
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Therapy Name *</label>
 <input
 required
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-bold"
 value={treatmentForm.name}
 onChange={e => setTreatmentForm({ ...treatmentForm, name: e.target.value })}
 />
 </div>
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Category *</label>
 <select
 required
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-black uppercase text-xs tracking-widest"
 value={treatmentForm.categoryId ||""}
 onChange={e => setTreatmentForm({ ...treatmentForm, categoryId: e.target.value })}
 >
 <option value="">-- Select --</option>
 {topLevelCategories.map(cat => (
 <React.Fragment key={cat.id}>
 <option value={cat.id}>{cat.name}</option>
 {subcategoriesOf(cat.id).map(sub => (
 <option key={sub.id} value={sub.id}>&nbsp;&nbsp;↳ {sub.name}</option>
 ))}
 </React.Fragment>
 ))}
 </select>
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <label className="flex items-center gap-3 px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl cursor-pointer">
 <input
 type="checkbox"
 className="size-5 accent-[#CBFF38]"
 checked={treatmentForm.isFeatured}
 onChange={e => setTreatmentForm({ ...treatmentForm, isFeatured: e.target.checked })}
 />
 <span className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-gray-700">
 <Star size={14} className="text-amber-500" fill="currentColor" /> Feature
 </span>
 </label>

 <label className="flex items-center gap-3 px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl cursor-pointer">
 <input
 type="checkbox"
 className="size-5 accent-[#CBFF38]"
 checked={treatmentForm.isActive}
 onChange={e => setTreatmentForm({ ...treatmentForm, isActive: e.target.checked })}
 />
 <span className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-gray-700">
 <Check size={14} className="text-green-500" /> Publish (Active)
 </span>
 </label>
 </div>

 <div className="space-y-2">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-6">
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">{isEl ? 'Ετικέτα τιμής (Ελληνικά)' : 'Price label (Greek)'}</label>
 <input
 maxLength={60}
 placeholder="Ιατρική Επίσκεψη"
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-bold"
 value={treatmentForm.priceLabel}
 onChange={e => setTreatmentForm({ ...treatmentForm, priceLabel: e.target.value })}
 />
 </div>
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">{isEl ? 'Ετικέτα τιμής (Αγγλικά)' : 'Price label (English)'}</label>
 <input
 maxLength={60}
 placeholder="Medical Consultation"
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-bold"
 value={treatmentForm.priceLabelEn}
 onChange={e => setTreatmentForm({ ...treatmentForm, priceLabelEn: e.target.value })}
 />
 </div>
 </div>
 <p className="text-[10px] text-gray-400 ml-1 leading-tight">
 {isEl
 ? 'Εμφανίζεται δίπλα στην τιμή. Αν μείνει κενό, εμφανίζεται το προεπιλεγμένο «Ξεκινά από».'
 : 'Shown next to the price. When empty, the default "Starts from" is shown.'}
 </p>
 </div>

 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">{isEl ? 'Το κουμπί κράτησης κλείνει' : 'Book button books'}</label>
 <select
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-bold text-sm"
 value={treatmentForm.bookAsTreatmentId ||""}
 onChange={e => setTreatmentForm({ ...treatmentForm, bookAsTreatmentId: e.target.value })}
 >
 <option value="">{isEl ? 'Αυτή τη θεραπεία (προεπιλογή)' : 'This therapy (default)'}</option>
 {treatments
 .filter(t => !editingItem || t.id !== editingItem.id)
 .map(t => (
 <option key={t.id} value={t.id}>{t.name}</option>
 ))}
 </select>
 <p className="text-[10px] text-gray-400 ml-1 leading-tight">
 {isEl
 ? 'Για χειρουργικές επεμβάσεις επιλέξτε τη θεραπεία της επίσκεψης, π.χ. «Medical Consultation – Plastic Surgeon», ώστε το ραντεβού να καταγράφεται ως επίσκεψη.'
 : 'For surgical procedures choose the consultation therapy, e.g. "Medical Consultation – Plastic Surgeon", so the appointment is recorded as the consultation.'}
 </p>
 </div>

 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Therapy Photo</label>
 <ImageUpload 
 value={treatmentForm.imageUrl} 
 onChange={(url) => setTreatmentForm({ ...treatmentForm, imageUrl: url })}
 />
 <p className="text-[10px] text-gray-400 mt-1 ml-1 leading-tight">
 <span className="font-bold text-gray-500">Recommended Size:</span> 800 x 400 pixels (16:9 Aspect Ratio).<br/>
 <span className="font-bold text-gray-500">Max File Size:</span> 200KB to 500KB.
 </p>
 </div>

 <div className="space-y-3">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">
 {isEl ? 'Κλινικές & Τιμές (επιλέξτε κλινικές και ορίστε τιμή €)' : 'Link Clinics & Pricing (select clinics and set € price)'}
 </label>
 {treatmentForm.clinicIds.length > 0 && (
 <span className="text-[10px] font-black text-gray-500 uppercase">
 {treatmentForm.clinicIds.length} {isEl ? 'επιλεγμένες' : 'selected'}
 </span>
 )}
 </div>

 {treatmentForm.clinicIds.length > 0 && (
 <div className="flex flex-wrap items-center gap-2 p-3 bg-lime-50/70 rounded-2xl border border-lime-200">
 <span className="text-[10px] font-black uppercase text-gray-600 tracking-wider">
 {isEl ? 'Μαζική τιμή:' : 'Bulk set:'}
 </span>
 <div className="relative">
 <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">€</span>
 <input
 type="number"
 step="0.01"
 min="0.01"
 placeholder={isEl ? 'Τιμή' : 'Price'}
 value={bulkPriceInput}
 onChange={(e) => setBulkPriceInput(e.target.value)}
 className="w-24 pl-6 pr-2 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-black"
 />
 </div>
 <input
 type="number"
 step="5"
 min="5"
 placeholder={isEl ? 'Λεπτά' : 'Min'}
 value={bulkDurationInput}
 onChange={(e) => setBulkDurationInput(e.target.value)}
 className="w-20 px-2.5 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-black"
 />
 <button
 type="button"
 onClick={() => {
 const nextMap = { ...clinicPricingMap };
 treatmentForm.clinicIds.forEach((cId) => {
 const prev = nextMap[cId] || { price: "", durationMinutes: "30" };
 nextMap[cId] = {
 price: bulkPriceInput !== "" ? bulkPriceInput : prev.price,
 durationMinutes: bulkDurationInput !== "" ? bulkDurationInput : prev.durationMinutes,
 };
 });
 setClinicPricingMap(nextMap);
 toast.success(isEl ? "Εφαρμόστηκε στις επιλεγμένες κλινικές." : "Applied to selected clinics.");
 }}
 className="px-3 py-1.5 bg-black text-[#CBFF38] rounded-xl text-[10px] font-black uppercase tracking-wider hover:opacity-90"
 >
 {isEl ? 'Εφαρμογή σε όλες' : 'Apply to all'}
 </button>
 </div>
 )}

 <div className="space-y-2 max-h-64 overflow-y-auto p-3 bg-gray-50 rounded-2xl border border-gray-100">
 {clinics.map(clinic => {
 const isSelected = treatmentForm.clinicIds.includes(clinic.id);
 const entry = clinicPricingMap[clinic.id] || { price: "", durationMinutes: "30" };
 return (
 <div
 key={clinic.id}
 className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${
 isSelected
 ?"bg-white border-[#CBFF38] shadow-xs"
 :"bg-white/70 border-gray-100 text-gray-500 hover:border-gray-200"
 }`}
 >
 <button
 type="button"
 onClick={() => {
 const updatedIds = isSelected
 ? treatmentForm.clinicIds.filter(id => id !== clinic.id)
 : [...treatmentForm.clinicIds, clinic.id];
 setTreatmentForm({ ...treatmentForm, clinicIds: updatedIds });
 if (!isSelected && !clinicPricingMap[clinic.id]) {
 setClinicPricingMap((prev) => ({
 ...prev,
 [clinic.id]: {
 price: bulkPriceInput || "",
 durationMinutes: bulkDurationInput || "30",
 },
 }));
 }
 }}
 className="flex items-center gap-2.5 text-left min-w-0 flex-1"
 >
 <div className={`size-4 rounded flex items-center justify-center border shrink-0 transition-all ${
 isSelected ?"bg-[#CBFF38] border-[#CBFF38] text-black" :"border-gray-300 bg-white"
 }`}>
 {isSelected && <Check size={10} strokeWidth={4} />}
 </div>
 <span className={`text-[11px] uppercase tracking-wide truncate ${isSelected ? "text-gray-900 font-bold" : "text-gray-500"}`}>
 {clinic.name}
 </span>
 </button>

 {isSelected && (
 <div className="flex items-center gap-2 shrink-0 pl-6 sm:pl-0">
 <div className="relative">
 <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gray-400">€</span>
 <input
 type="number"
 step="0.01"
 min="0"
 placeholder="0"
 value={entry.price}
 onChange={(e) =>
 setClinicPricingMap((prev) => ({
 ...prev,
 [clinic.id]: { ...entry, price: e.target.value },
 }))
 }
 className="w-20 pl-5 pr-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-black text-gray-900 outline-none focus:bg-white focus:border-black"
 title={isEl ? 'Τιμή (€)' : 'Price (€)'}
 />
 </div>
 <div className="relative">
 <input
 type="number"
 step="5"
 min="5"
 placeholder="30"
 value={entry.durationMinutes}
 onChange={(e) =>
 setClinicPricingMap((prev) => ({
 ...prev,
 [clinic.id]: { ...entry, durationMinutes: e.target.value },
 }))
 }
 className="w-16 pl-2 pr-6 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-bold text-gray-700 outline-none focus:bg-white focus:border-black"
 title={isEl ? 'Διάρκεια (λεπτά)' : 'Duration (min)'}
 />
 <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-gray-400">m</span>
 </div>
 </div>
 )}
 </div>
 );
 })}
 </div>
 </div>

 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Short Summary *</label>
 <textarea
 required
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-medium h-24"
 value={treatmentForm.shortDescription}
 onChange={e => setTreatmentForm({ ...treatmentForm, shortDescription: e.target.value })}
 />
 </div>

 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Detailed Description</label>
 <textarea
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-medium h-40"
 value={treatmentForm.fullDescription}
 onChange={e => setTreatmentForm({ ...treatmentForm, fullDescription: e.target.value })}
 />
 </div>

 <div className="flex gap-4 pt-6">
 <button type="button" onClick={() => setIsTreatmentModalOpen(false)} className="flex-1 h-14 bg-gray-50 text-gray-500 font-black uppercase text-xs tracking-widest rounded-2xl hover:bg-gray-100">Cancel</button>
 <button type="submit" disabled={isSaving} className="flex-1 h-14 bg-[#CBFF38] text-black font-black uppercase text-xs tracking-widest rounded-2xl hover:bg-lime-400 disabled:opacity-60 disabled:cursor-not-allowed">{isSaving ?"Saving…" :"Save Therapy"}</button>
 </div>
 </form>
 </div>
 </div>
 )}

 {/* Category Modal */}
 {isCategoryModalOpen && (
 <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[10000]">
 <div className="bg-white rounded-[40px] shadow-2xl w-full max-w-md p-5 md:p-10 relative max-h-[90vh] overflow-y-auto">
 <button onClick={() => setIsCategoryModalOpen(false)} className="absolute top-8 right-8 text-gray-400 hover:text-gray-900"><X size={20} /></button>

 <div className="mb-8 text-center">
 <h3 className="text-2xl font-black text-gray-900 uppercase tracking-tighter">{editingItem ?"Edit Category" :"New Category"}</h3>
 </div>

 <form onSubmit={handleCreateCategory} className="space-y-6">
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Category Name</label>
 <input
 required
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-bold"
 value={categoryForm.name}
 onChange={e => setCategoryForm({ ...categoryForm, name: e.target.value })}
 />
 </div>
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Parent Category</label>
 <select
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-black uppercase text-xs tracking-widest"
 value={categoryForm.parentId ||""}
 onChange={e => setCategoryForm({ ...categoryForm, parentId: e.target.value })}
 >
 <option value="">— None (top-level) —</option>
 {topLevelCategories
 .filter(c => !editingItem || c.id !== editingItem.id)
 .map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
 </select>
 <p className="text-[10px] text-gray-400 ml-1">Pick a parent to make this a subcategory. Leave as top-level otherwise.</p>
 </div>
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">{isEl ? 'Σειρά εμφάνισης' : 'Display order'}</label>
 <input
 type="number"
 min={0}
 step={1}
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-bold"
 value={categoryForm.sortOrder}
 onChange={e => setCategoryForm({ ...categoryForm, sortOrder: Number(e.target.value) || 0 })}
 />
 <p className="text-[10px] text-gray-400 ml-1">{isEl ? 'Μικρότερος αριθμός = εμφανίζεται πρώτη (π.χ. 10, 20, 30). Ίδιος αριθμός = αλφαβητικά. Για υποκατηγορία, η σειρά ισχύει μέσα στην κύρια κατηγορία της.' : 'Lower number = shown first (e.g. 10, 20, 30). Same number = alphabetical. For a subcategory the order applies inside its main category.'}</p>
 </div>
 <div className="space-y-2">
 <label className="text-[10px] font-black uppercase text-gray-500 tracking-widest ml-1">Description</label>
 <textarea
 className="w-full px-5 py-4 bg-gray-50 border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#CBFF38] font-medium h-24"
 value={categoryForm.description}
 onChange={e => setCategoryForm({ ...categoryForm, description: e.target.value })}
 />
 </div>
 <button type="submit" disabled={isSaving} className="w-full h-14 bg-[#0B1120] text-white font-black uppercase text-xs tracking-widest rounded-2xl hover:bg-gray-800 disabled:opacity-60 disabled:cursor-not-allowed">
 {isSaving ?"Saving…" : editingItem ?"Update Category" :"Create Category"}
 </button>
 </form>
 </div>
 </div>
 )}
 </div>
 );
};

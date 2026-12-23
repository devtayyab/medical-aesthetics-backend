import { toast } from "react-hot-toast";
import React, { useEffect, useState, useMemo } from"react";
import { useDispatch, useSelector } from"react-redux";
import { useSearchParams, useNavigate, Link } from"react-router-dom";
import { searchClinics } from"@/store/slices/clientSlice";
import { RootState, AppDispatch } from"@/store";
import { SearchBar } from"@/components/organisms/SearchBar";
import { ClinicCard } from"@/components/molecules/ClinicCard/ClinicCard";
import { TreatmentCard } from"@/components/molecules/TreatmentCard/TreatmentCard";
import { 
 MapPin, X, Filter, ChevronDown, List, Map as MapIcon, 
 Star, Search as SearchIcon, Calendar, Info, ArrowRight,
 Maximize2, Settings2, Sparkles, ChevronUp, Tag, Check
} from"lucide-react";
import { ClinicMap } from"@/components/organisms/ClinicMap/ClinicMap";
import { motion, AnimatePresence } from"framer-motion";
import { css, injectGlobal } from"@emotion/css";

// Assets
import SearchHero from"@/assets/Search_Hero.png";
import { treatmentPath } from "@/utils/treatmentUrl";
import { useCategoryTree } from "@/hooks/useCategoryTree";
import { setPageMeta } from "@/utils/seo";
import { categoryDisplayName } from "@/utils/greekText";
import BotoxElite from"@/assets/Treatments/botox_elite.png";

// Clean UI: Hide scrollbars
injectGlobal`
 .no-scrollbar::-webkit-scrollbar { display: none; }
 .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
`;

const searchHeader = (isExpanded: boolean) => css`
 background: #121212;
 position: relative;
 overflow: hidden;
 transition: all 0.5s cubic-bezier(0.4, 0, 0.2, 1);
 padding: ${isExpanded ? '60px 0 80px' : '20px 0'};
 
 &::before {
 content: '';
 position: absolute;
 top: 0;
 right: 0;
 bottom: 0;
 left: 0;
 background-image: url(${SearchHero});
 background-size: cover;
 background-position: center 30%;
 opacity: 0.15;
 }
`;

const filterPill = (active: boolean) => css`
 padding: 10px 22px;
 border-radius: 40px;
 font-size: 11px;
 font-weight: 700;
 transition: all 0.2s ease;
 background: ${active ? '#F8FAFC' : 'white'};
 color: ${active ? '#000' : '#64748B'};
 border: 1.5px solid ${active ? '#E2E8F0' : '#F1F5F9'};
 display: flex;
 align-items: center;
 gap: 10px;
 white-space: nowrap;
 cursor: pointer;

 &:hover {
 border-color: #CBFF38;
 background: #F8FAFC;
 }
`;

const featuredHeroStyle = css`
 background: white;
 border-radius: 40px;
 overflow: hidden;
 display: flex;
 flex-direction: column;
 @media (min-width: 1024px) {
 flex-direction: row;
 }
 box-shadow: 0 40px 100px rgba(0,0,0,0.08);
 margin-bottom: 50px;
 border: 1px solid #F1F5F9;
 height: auto;
 min-height: 480px;
`;

export const Search: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
 const navigate = useNavigate();
 const [searchParams, setSearchParams] = useSearchParams();
 const { clinics, treatments, isLoading, total } = useSelector(
 (state: RootState) => state.client
 );
 const totalClinics = useSelector((state: RootState) => state.client.totalClinics);
 const totalTreatments = useSelector((state: RootState) => state.client.totalTreatments);
 const { isAuthenticated } = useSelector((state: RootState) => state.auth);

 const [showDesktopMap, setShowDesktopMap] = useState<boolean>(true);
 const [showMobileMap, setShowMobileMap] = useState<boolean>(false);
 const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
 const [selectedClinicForMap, setSelectedClinicForMap] = useState<any | null>(null);

 const [isScrolled, setIsScrolled] = useState(false);

 // Scroll listener for minimizing header
 useEffect(() => {
 const handleScroll = () => {
 setIsScrolled(window.scrollY > 100);
 };
 window.addEventListener("scroll", handleScroll);
 return () => window.removeEventListener("scroll", handleScroll);
 }, []);

 const [activeTab, setActiveTab] = useState<'treatments' | 'clinics'>('treatments');

 // Search states
 const [query, setQuery] = useState(searchParams.get("query") || searchParams.get("q") ||"");
 const [location, setLocation] = useState(searchParams.get("location") ||"");
 const [category, setCategory] = useState<string | undefined>(searchParams.get("category") || undefined);
 const [searchDate, setSearchDate] = useState<string | null>(searchParams.get("search_date") || null);
 const [searchTimeWindow, setSearchTimeWindow] = useState<string | null>(searchParams.get("search_time_window") || null);

 // Keep filter state in sync with the URL: header/home/treatments links navigate to
 // /search?... while this page is already mounted, so state must follow searchParams.
 useEffect(() => {
 setQuery(searchParams.get("query") || searchParams.get("q") ||"");
 setLocation(searchParams.get("location") ||"");
 setCategory(searchParams.get("category") || undefined);
 setSearchDate(searchParams.get("search_date") || null);
 setSearchTimeWindow(searchParams.get("search_time_window") || null);
 }, [searchParams]);

 const isGreek = typeof window === 'undefined' || localStorage.getItem('preferredLang') !== 'en';

 // Tab title: a home-page tile links by category id, so show the category's name, not the id.
 const { categories: seoCategoryTree } = useCategoryTree();
 useEffect(() => {
 if (!category || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(category)) return;
 let name = '';
 for (const top of seoCategoryTree || []) {
 if (top.id === category) { name = top.name; break; }
 const child = (top.children || []).find((c) => c.id === category);
 if (child) { name = child.name; break; }
 }
 if (!name) return;
 setPageMeta({
 title: isGreek ? `${name} – Θεραπείες | BeautyDoctors` : `${name} – Treatments | BeautyDoctors`,
 description: isGreek
 ? `Εξερευνήστε θεραπείες στην κατηγορία ${name} από πιστοποιημένους ιατρούς και κλινικές στο BeautyDoctors.`
 : `Explore ${name} treatments offered by verified doctors and clinics on BeautyDoctors.`,
 });
 }, [category, seoCategoryTree, isGreek]);

 // The filter bar sticks right under the site header; measure the header so the bar is
 // never tucked behind it (a fixed offset cut the "Treatments (n)" heading on phones).
 const [siteHeaderHeight, setSiteHeaderHeight] = useState(72);
 useEffect(() => {
 const el = document.querySelector('header');
 if (!el) return;
 const measure = () => setSiteHeaderHeight(Math.round(el.getBoundingClientRect().height));
 measure();
 const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
 ro?.observe(el);
 window.addEventListener('resize', measure);
 return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
 }, []);

 // Filter states: Default per platform rules & lawyer terms is Alphabetical (A-Z) with no paid placement
 const [sortBy, setSortBy] = useState<'alphabetical' | 'distance' | 'price-asc' | 'price-desc' | 'rating'>('alphabetical');
 const [ratingFilter, setRatingFilter] = useState<'any' | '4.5-plus' | '4.0-plus'>('any');
 const [salonsFilter, setSalonsFilter] = useState<string | null>(null);
 const [openDropdown, setOpenDropdown] = useState<'sort' | 'rating' | 'salons' | null>(null);

 // Geolocation
 useEffect(() => {
 if ("geolocation" in navigator) {
 navigator.geolocation.getCurrentPosition(
 (position) => {
 setUserCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
 }
 );
 }
 }, []);

 // Sync states whenever searchParams URL parameter changes (e.g. clicking category link in navbar)
 useEffect(() => {
    setQuery(searchParams.get("query") || searchParams.get("q") || "");
    setLocation(searchParams.get("location") || "");
    setCategory(searchParams.get("category") || undefined);
    setSearchDate(searchParams.get("search_date") || null);
    setSearchTimeWindow(searchParams.get("search_time_window") || null);
 }, [searchParams]);

 useEffect(() => {
 dispatch(
 searchClinics({
 search: query,
 location: location || undefined,
 category,
 search_date: searchDate,
 search_time_window: searchTimeWindow,
 lat: userCoords?.lat,
 lng: userCoords?.lng,
 sortBy,
 rating: ratingFilter !== 'any' ? ratingFilter : undefined,
 salon_type: salonsFilter || undefined,
 } as any)
 );
 }, [dispatch, query, location, category, searchDate, searchTimeWindow, userCoords, sortBy, ratingFilter, salonsFilter]);

 const handleSearch = (filters: any) => {
 // Merge with current state so filters the SearchBar doesn't manage (location, date)
 // survive a search instead of being dropped from the URL.
 const merged: Record<string, any> = {
 query,
 location,
 category,
 search_date: searchDate,
 search_time_window: searchTimeWindow,
 ...filters,
 };
 // A new text search starts fresh: the category she arrived with (a home page tile) must
 // not keep narrowing it, or "Skin Booster" finds nothing inside another category.
 const typed = String(filters?.query ?? '').trim();
 if (typed && typed !== String(query || '').trim()) delete merged.category;
 const params = new URLSearchParams();
 Object.keys(merged).forEach(key => {
 if (merged[key]) params.set(key === 'query' ? 'q' : key, merged[key]);
 });
 // State syncs from searchParams via the effect above
 setSearchParams(params);
 };

 const requestLocation = () => {
 if ("geolocation" in navigator) {
 navigator.geolocation.getCurrentPosition(
 (position) => {
 const coords = { lat: position.coords.latitude, lng: position.coords.longitude };
 setUserCoords(coords);
 // Auto-trigger search with coordinates
 dispatch(searchClinics({
 search: query,
 lat: coords.lat,
 lng: coords.lng,
 sortBy: 'distance'
 } as any));
 setSortBy('distance'); // Switch sort to distance
 },
 (error) => {
 console.error("Location access denied:", error);
 toast(isGreek ? "Ενεργοποιήστε την πρόσβαση τοποθεσίας για να δείτε κλινικές κοντά σας." : "Please enable location access to see clinics near you.");
 }
 );
 }
 };

 const mapCenter = useMemo(() => {
 if (selectedClinicForMap?.latitude) return [Number(selectedClinicForMap.latitude), Number(selectedClinicForMap.longitude)] as [number, number];
 if (userCoords) return [userCoords.lat, userCoords.lng] as [number, number];
 return [37.9838, 23.7275] as [number, number];
 }, [userCoords, selectedClinicForMap]);

 return (
 <div className="min-h-screen bg-[#FDFDFD] relative">
 {/* Premium Search Header - Minimizable */}
 {(activeTab === 'clinics' || activeTab === 'treatments') && (
 <header className={`bg-gradient-to-b from-[#E9E9EB] via-[#F4F4F5] to-[#E4E4E7] transition-all duration-700 relative z-[70] ${isScrolled ? 'py-4 sm:py-10' : 'pt-12 pb-12 sm:pt-20 sm:pb-20'}`}>
 <div className="container mx-auto px-4 sm:px-8 relative z-10 flex flex-col items-center justify-between gap-6 sm:gap-12">
 <div className={`w-full transition-all duration-700 ${isScrolled ? 'flex items-center justify-between gap-4' : 'text-center lg:text-left lg:w-1/2'}`}>
 <h1 className={`text-[#111827] font-black tracking-tighter transition-all duration-700 mb-0 whitespace-nowrap ${isScrolled ? 'text-lg sm:text-2xl' : 'text-3xl sm:text-4xl lg:text-5xl mb-4 sm:mb-8'}`}>
 {isGreek ? <>ΑΝΑΖΗΤΗΣΗ <span className="inline-block bg-black text-[#CBFF38] px-2.5 py-0.5 rounded-lg">ΘΕΡΑΠΕΙΩΝ</span></> : <>SEARCH <span className="inline-block bg-black text-[#CBFF38] px-2.5 py-0.5 rounded-lg">TREATMENTS</span></>}
 </h1>
 {!isScrolled && <div className="h-1 w-20 bg-[#CBFF38] mx-auto lg:mx-0 mb-8 rounded-full hidden sm:block"></div>}
 <div className={`w-full transition-all ${isScrolled ? 'max-w-[150px] sm:max-w-md' : 'max-w-2xl mx-auto lg:mx-0'}`}>
 <SearchBar 
 initialFilters={{ query, location, category, search_date: searchDate, search_time_window: searchTimeWindow }}
 onSearch={handleSearch}
 className={`transition-all duration-700 !max-w-none shadow-2xl !bg-white ![backdrop-filter:none] !border-gray-200 ${isScrolled ? 'scale-90 origin-right' : ''}`}
 />
 </div>
 </div>
 </div>
 </header>
 )}

 {/* Modern Filter Pill Bar */}
 <section className="bg-white py-3 sm:py-6 border-b border-gray-100 sticky z-[60] overflow-visible" style={{ top: Math.max(0, siteHeaderHeight - 1) }}>
 <div className="container mx-auto px-4 sm:px-8 relative">
 <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
 {/* Main Tabs */}
 <div className="flex items-center gap-4 sm:gap-6 sm:pr-8 sm:border-r border-gray-100 h-10 flex-shrink-0 bg-white z-10 overflow-x-auto no-scrollbar">
 <button 
 onClick={() => setActiveTab('treatments')}
 className={`text-[10px] sm:text-[12px] font-black uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'treatments' ? 'text-black border-b-2 sm:border-b-4 border-[#CBFF38] pb-1' : 'text-gray-400'}`}
 >
 {isGreek ? `Θεραπείες (${totalTreatments})` : `Treatments (${totalTreatments})`}
 </button>
 </div>

 {/* Scrollable container for pills */}
 <div className="flex items-center gap-2 sm:gap-4 overflow-x-auto no-scrollbar pb-1 flex-1 -mx-4 sm:mx-0 px-4 sm:px-0">
 {/* Sort Ref Button */}
 <div className="flex-shrink-0">
 <button 
 onClick={() => setOpenDropdown(openDropdown === 'sort' ? null : 'sort')}
 className={filterPill(sortBy !== 'alphabetical')}
 >
 <List size={12} className="text-gray-400" /> {isGreek ? 'Ταξινόμηση' : 'Sort'}
 <ChevronDown size={12} />
 </button>
 </div>

 {/* Map sits next to Sort (it used to float over the cards) */}
 <div className="flex-shrink-0 lg:hidden">
 <button onClick={() => setShowMobileMap(true)} className={filterPill(false)}>
 <MapIcon size={12} className="text-gray-400" /> {isGreek ? 'Χάρτης' : 'Map'}
 </button>
 </div>

 </div>
 </div>

 {/* Dropdowns Rendered OUTSIDE the overflowing div */}
 <AnimatePresence>
 {openDropdown && (
 <>
 <motion.div 
 initial={{ opacity: 0 }} 
 animate={{ opacity: 1 }} 
 exit={{ opacity: 0 }}
 onClick={() => setOpenDropdown(null)} 
 className="fixed inset-0 z-10 bg-black/5" 
 />
 <motion.div 
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 exit={{ opacity: 0, y: 10 }}
 className="absolute top-full left-8 mt-2 w-64 bg-white rounded-3xl shadow-[0_32px_64px_-12px_rgba(0,0,0,0.14)] border border-gray-100 p-3 z-20"
 >
 {openDropdown === 'sort' && [
  { id: 'alphabetical', label: isGreek ? 'Αλφαβητικά (A-Z)' : 'Alphabetical (A-Z)' },
  { id: 'distance', label: isGreek ? 'Απόσταση' : 'Distance' },
  ...(isAuthenticated ? [
    { id: 'price-asc', label: isGreek ? 'Τιμή: Χαμηλή σε Υψηλή' : 'Price: Low to High' },
    { id: 'price-desc', label: isGreek ? 'Τιμή: Υψηλή σε Χαμηλή' : 'Price: High to Low' },
  ] : []),
  { id: 'rating', label: isGreek ? 'Κορυφαία Βαθμολογία' : 'Top Rated' }
 ].map(opt => (
 <button 
 key={opt.id}
 onClick={() => { setSortBy(opt.id as any); setOpenDropdown(null); }}
 className={`w-full text-left px-4 py-4 rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] hover:bg-gray-50 flex items-center justify-between transition-colors ${sortBy === opt.id ? 'text-[#CBFF38] bg-[#121212]' : 'text-gray-600'}`}
 >
 {opt.label}
 {sortBy === opt.id && <Check size={14} />}
 </button>
 ))}


 {openDropdown === 'salons' && ['Any', 'Medical Clinic', 'Beauty Salon', 'Spa', 'Dermatology'].map(type => (
 <button 
 key={type}
 onClick={() => { setSalonsFilter(type === 'Any' ? null : type); setOpenDropdown(null); }}
 className={`w-full text-left px-4 py-4 rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] hover:bg-gray-50 flex items-center justify-between transition-colors ${salonsFilter === type || (type === 'Any' && !salonsFilter) ? 'text-[#CBFF38] bg-[#121212]' : 'text-gray-600'}`}
 >
 {type}
 {((type === 'Any' && !salonsFilter) || salonsFilter === type) && <Check size={14} />}
 </button>
 ))}

 {openDropdown === 'rating' && [
 { id: 'any', label: 'Any Rating' },
 { id: '4.5-plus', label: '4.5+ Stars' },
 { id: '4.0-plus', label: '4.0+ Stars' }
 ].map(opt => (
 <button 
 key={opt.id}
 onClick={() => { setRatingFilter(opt.id as any); setOpenDropdown(null); }}
 className={`w-full text-left px-4 py-4 rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] hover:bg-gray-50 flex items-center justify-between transition-colors ${ratingFilter === opt.id || (opt.id === 'any' && ratingFilter === 'any') ? 'text-[#CBFF38] bg-[#121212]' : 'text-gray-600'}`}
 >
 {opt.label}
 { (ratingFilter === opt.id || (opt.id === 'any' && ratingFilter === 'any')) && <Check size={14} />}
 </button>
 ))}
 </motion.div>
 </>
 )}
 </AnimatePresence>
 </div>
 </section>

 <main className="transition-all duration-700 min-h-screen relative">
 {activeTab === 'treatments' && (
 <div className="absolute inset-0 bg-[#121212]" />
 )}
 <div className={`relative z-10 min-h-screen ${activeTab !== 'treatments' ? 'bg-[#FDFDFD]' : ''}`}>
 <div className="container mx-auto px-4 sm:px-8 py-4 sm:py-6">
 {activeTab === 'treatments' && (
 <motion.div 
 initial={{ opacity: 0, y: 20 }}
 animate={{ opacity: 1, y: 0 }}
 className="max-w-4xl mb-10 pt-6"
 >
 <h1 className="text-3xl sm:text-4xl md:text-5xl font-black uppercase tracking-tighter text-white leading-tight mb-4">
 {isGreek ? (
 <>ΒΡΕΙΤΕ ΤΗ <span className="text-[#CBFF38]">ΘΕΡΑΠΕΙΑ</span> <br/>
 ΠΟΥ ΣΑΣ ΤΑΙΡΙΑΖΕΙ</>
 ) : (
 <>Find the <span className="text-[#CBFF38]">therapy</span> <br/>
 that fits you</>
 )}
 </h1>
 <p className="text-base md:text-lg font-medium text-gray-400 max-w-2xl leading-relaxed">
 {isGreek
 ? 'Ανακαλύψτε επεμβατικές και μη επεμβατικές θεραπείες ανά ειδικότητα, ανάγκη και αποτέλεσμα.'
 : 'Discover invasive and non-invasive treatments by specialty, need, and outcome.'}
 </p>
 </motion.div>
 )}

 <div className={`max-w-7xl mx-auto transition-all ${activeTab === 'treatments' ? 'bg-[#1C1C1C] p-5 sm:p-8 rounded-[2rem] sm:rounded-[3rem] border border-white/5' : ''}`}>
 {/* Results Header for Clinics */}
 {activeTab === 'clinics' && (
 <div className="mb-8">
 <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
 <div>
 <h3 className="text-2xl md:text-3xl font-black text-gray-900 tracking-tighter uppercase">
 {total} <span className="text-gray-400 font-bold">{isGreek ? 'ΑΠΟΤΕΛΕΣΜΑΤΑ ΓΙΑ' : 'Results for'}</span> {query || (isGreek ? 'ΚΛΙΝΙΚΕΣ' : 'Clinics')}
 </h3>
 {location && (
 <p className="text-xs font-bold text-[#CBFF38] uppercase tracking-[0.3em] mt-2 bg-black inline-block px-4 py-2 rounded-lg">
 {isGreek ? 'ΠΕΡΙΟΧΗ' : 'Area'}: {location}
 </p>
 )}
 </div>
 <button
 type="button"
 onClick={() => setShowMobileMap((prev) => !prev)}
 className="hidden lg:inline-flex items-center gap-2 bg-black text-[#CBFF38] px-5 py-3 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-md hover:bg-gray-900 transition-all"
 >
 <MapIcon size={16} /> {showMobileMap ? (isGreek ? 'ΚΛΕΙΣΙΜΟ ΧΑΡΤΗ' : 'Close Map') : (isGreek ? 'ΠΡΟΒΟΛΗ ΧΑΡΤΗ' : 'View Map')}
 </button>
 </div>
 <div className="hidden lg:block w-full h-[340px] rounded-[28px] overflow-hidden border border-gray-200 shadow-sm mb-8">
 <ClinicMap clinics={clinics} center={mapCenter} />
 </div>
 </div>
 )}

 {/* Main Results Grid */}
 <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-12">
 {isLoading ? (
 Array(6).fill(0).map((_, i) => <div key={i} className="h-[400px] bg-gray-50 rounded-[40px] animate-pulse border border-gray-100" />)
 ) : (
 activeTab === 'clinics' ? (
 clinics.length > 0 ? (
 clinics.map((clinic, idx) => (
 <ClinicCard 
 key={clinic.id} 
 clinic={clinic} 
 index={idx}
 onSelect={(c) => navigate(`/clinic/${c.id}`)}
 />
 ))
 ) : (
 <div className="col-span-full py-12 text-center">
 <div className="size-16 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-4">
 <SearchIcon className="text-gray-300" size={24} />
 </div>
 <h3 className="text-xl font-bold text-gray-900 mb-1">{isGreek ? 'Δεν βρέθηκαν αποτελέσματα' : 'No results found'}</h3>
 <p className="text-gray-500">{isGreek ? 'Δοκιμάστε άλλα φίλτρα ή άλλη περιοχή.' : 'Try adjusting your search filters or location.'}</p>
 </div>
 )
 ) : (
 <div className="col-span-full">
 {/* Group treatments by category for the premium Greek look */}
 {Object.entries(
 treatments.reduce((acc: any, t: any) => {
 const cat = t.category || (isGreek ? 'Γενική αισθητική' : 'General Aesthetics');
 if (!acc[cat]) acc[cat] = [];
 acc[cat].push(t);
 return acc;
 }, {})
 )
 // Categories in the order set in the admin panel (main category, then its subcategories).
 .sort(([, a]: any, [, b]: any) =>
 Math.min(...a.map((t: any) => t.categoryOrder ?? 100000)) - Math.min(...b.map((t: any) => t.categoryOrder ?? 100000)))
 .map(([category, items]: any) => (
 <div key={category} className="mb-10">
 <div className="flex items-center gap-4 mb-6 border-b border-white/10 pb-3">
 <div className="size-10 bg-[#CBFF38]/10 rounded-xl flex items-center justify-center text-[#CBFF38] border border-[#CBFF38]/20">
 <Sparkles size={16} />
 </div>
 <h2 className="text-xl md:text-2xl font-black text-white tracking-tighter">{categoryDisplayName(category, isGreek)}</h2>
 </div>
 <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
 {items.map((t: any) => (
 <TreatmentCard 
 key={t.serviceId || t.id} 
 treatment={t} 
 onSelect={(treatment) => navigate(treatmentPath(treatment))} 
 />
 ))}
 </div>
 </div>
 ))}
 </div>
 )
 )}
 </div>
 </div>
 </div>
 </div>
 </main>

 <AnimatePresence>
 {showMobileMap && (
 <motion.div initial={{ opacity: 0, y: 100 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 100 }} className="fixed inset-0 bg-white z-[1001] flex flex-col">
 <div className="p-6 bg-[#121212] text-white flex justify-between items-center">
 <span className="font-black uppercase">{isGreek ? 'ΧΑΡΤΗΣ' : 'Map'}</span>
 <button onClick={() => setShowMobileMap(false)} className="bg-white/10 p-2 rounded-xl text-[#CBFF38]"><X size={24} /></button>
 </div>
 <div className="flex-1">
 <ClinicMap clinics={clinics} center={mapCenter} />
 </div>
 </motion.div>
 )}
 </AnimatePresence>
 </div>
 );
};


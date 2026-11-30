import React, { useEffect, useState } from"react";
import type { Treatment } from"@/types";
import { useParams, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import type { RootState } from "@/store";
import { clinicsAPI } from "@/services/api";
import { treatmentIdFromParam, treatmentPath } from "@/utils/treatmentUrl";
import { Button } from "@/components/atoms/Button/Button";
import { css } from "@emotion/css";
import { MapPin, ChevronRight, Info, Shield, Award, Sparkles, Check, Euro, Clock, Map as MapIcon, Layout, Maximize2, Settings2, Lock } from "lucide-react";
import { motion, AnimatePresence } from"framer-motion";
import { ClinicMap } from"@/components/organisms/ClinicMap/ClinicMap";
import { SearchBar } from"@/components/organisms/SearchBar";
import BotoxImg from"@/assets/Botox.jpg";

import { getImageUrl } from "@/utils/imageUrl";
import { getPreferredLanguage } from "@/utils/language";
import { setPageMeta, stripHtmlForMeta } from "@/utils/seo";

// Category Icons
import DermaIcon from"@/assets/Icons/TreatmentIcons/DermaIcon.svg";
import CosmeticIcon from"@/assets/Icons/TreatmentIcons/CosmeticIcon.svg";
import BodyIcon from"@/assets/Icons/TreatmentIcons/BodyIcon.svg";
import HairIcon from"@/assets/Icons/TreatmentIcons/HairIcon.svg";
import DentistIcon from"@/assets/Icons/TreatmentIcons/Dentisticon.svg";

const categories = [
 { id:"dermatology", name:"Dermatology", icon: DermaIcon },
 { id:"plastic-surgery", name:"Plastic Surgery", icon: CosmeticIcon },
 { id:"aesthetics", name:"Aesthetics", icon: BodyIcon },
 { id:"hair", name:"Hair Treatments", icon: HairIcon },
 { id:"dentistry", name:"Dentistry", icon: DentistIcon },
];

// Premium Assets
import RhinoplastyElite from"@/assets/Treatments/rhinoplasty_elite.png";
import BotoxElite from"@/assets/Treatments/botox_elite.png";
import HairElite from"@/assets/Treatments/hair_transplant_elite.png";
import FillersElite from"@/assets/Treatments/fillers_elite.png";
import EyesElite from"@/assets/Treatments/eyes_surgery_elite.png";
import RejuvenationElite from"@/assets/Treatments/rejuvenation_elite.png";
import PrpElite from"@/assets/Treatments/prp_therapy_elite.png";
import BeardElite from"@/assets/Treatments/beard_transplant_elite.png";
import { NotFound } from "@/pages/NotFound/NotFound";

const getFallbackImage = (name: string): string => {
 const n = name.toLowerCase();
 if (n.includes('botox') || n.includes('wrinkle')) return BotoxElite;
 if (n.includes('filler') || n.includes('lip')) return FillersElite;
 if (n.includes('rhinoplasty') || n.includes('nose')) return RhinoplastyElite;
 if (n.includes('hair') || n.includes('transplant')) return HairElite;
 if (n.includes('eye') || n.includes('bleph')) return EyesElite;
 if (n.includes('skin') || n.includes('rejuvenation') || n.includes('peel') || n.includes('facial')) return RejuvenationElite;
 if (n.includes('prp')) return PrpElite;
 if (n.includes('beard')) return BeardElite;
 return BotoxImg;
};

const heroContainer = (showMap: boolean) => css`
 display: flex;
 flex-direction: column;
 @media (min-width: 1024px) {
 flex-direction: row;
 }
 background: #000;
 border-radius: 0;
 overflow: hidden;
 height: auto;
 @media (min-width: 1024px) {
 height: 450px;
 }
 position: relative;
 border-bottom: 1px solid rgba(255,255,255,0.05);
`;

const infoSide = (showMap: boolean) => css`
 flex: ${showMap ? '1.3' : '1'};
 background: linear-gradient(135deg, #121212 0%, #1a1a1a 100%);
 color: white;
 display: flex;
 flex-direction: column;
 @media (min-width: 768px) {
 flex-direction: row;
 }
 overflow: hidden;
 transition: all 0.6s cubic-bezier(0.4, 0, 0.2, 1);
 position: relative;
 z-index: 10;
`;

const mapSide = css`
 flex: 0.7;
 background: #e5e7eb;
 min-height: 350px;
 position: relative;
 border-left: 1px solid rgba(255,255,255,0.1);
`;

const treatmentCardImage = css`
  width: 100%;
  @media (min-width: 768px) {
    width: 45%;
    max-width: 440px;
  }
  height: 280px;
  @media (min-width: 768px) {
    height: 100%;
  }
  object-fit: cover;
  object-position: center;
  filter: saturate(0.95) contrast(1.05);
  border-radius: 1.5rem;
  padding: 0.75rem;
`;

const glassOverlay = css`
 position: absolute;
 inset: 0;
 background: radial-gradient(circle at 0% 0%, rgba(203, 255, 56, 0.05) 0%, transparent 50%);
 pointer-events: none;
`;

export const TreatmentDetails: React.FC = () => {
  // The URL is /treatment/<name>-<id>; older links carry only the id.
  const { id: idParam } = useParams<{ id: string }>();
  const id = treatmentIdFromParam(idParam);
  const navigate = useNavigate();
  const { isAuthenticated } = useSelector((state: RootState) => state.auth);
 const [treatment, setTreatment] = useState<Treatment & { offerings: any[] } | null>(null);
 const [isLoading, setIsLoading] = useState(true);
 const [showMap, setShowMap] = useState(true);
 const [imgError, setImgError] = useState(false);

 useEffect(() => {
 if (id) {
 clinicsAPI.getTreatmentDetails(id).then(res => {
 setTreatment(res.data);
 setIsLoading(false);
 }).catch(() => {
 setIsLoading(false);
 });
 }
 window.scrollTo(0, 0);
 }, [id]);

 useEffect(() => {
 if (!treatment?.name) return;
 // One address per treatment: an old or mistyped link is replaced by the one with the name.
 const canonicalPath = treatmentPath(treatment);
 if (decodeURIComponent(window.location.pathname) !== canonicalPath) {
 navigate(`${canonicalPath}${window.location.search}`, { replace: true });
 }
 const isEl = getPreferredLanguage() === "el";
 const cat = (treatment as any).categoryRef?.name || treatment.category;
 const desc =
 stripHtmlForMeta(treatment.shortDescription || treatment.fullDescription, 160) ||
 (isEl
 ? `Ανακαλύψτε τη θεραπεία ${treatment.name}${cat ? ` (${cat})` : ""} από πιστοποιημένους ιατρούς και κλινικές στο BeautyDoctors.`
 : `Explore ${treatment.name}${cat ? ` (${cat})` : ""} offered by verified doctors and clinics on BeautyDoctors.`);
 setPageMeta({
 title: `${treatment.name} | BeautyDoctors`,
 description: desc,
 image: treatment.imageUrl && !treatment.imageUrl.includes("placehold") ? getImageUrl(treatment.imageUrl) : undefined,
 url: `https://beautydoctors.gr${encodeURI(canonicalPath)}`,
 });
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [treatment]);


 const handleSearch = (filters: any) => {
 const params = new URLSearchParams();
 if (filters.query) params.set('query', filters.query);
 if (filters.category) params.set('category', filters.category);
 navigate(`/search?${params.toString()}`);
 };

 if (isLoading) return (
 <div className="h-screen bg-black flex items-center justify-center">
 <motion.div 
 animate={{ scale: [1, 1.1, 1], opacity: [0.3, 1, 0.3] }}
 transition={{ duration: 1.5, repeat: Infinity }}
 className="text-[#CBFF38] font-black tracking-[1em] text-[10px] uppercase"
 >
 Analyzing Protocol...
 </motion.div>
 </div>
 );

 if (!treatment) return <NotFound homePath="/treatments" message={{ el: "Η θεραπεία δεν βρέθηκε.", en: "This treatment was not found." }} />;

 // The API returns no offerings (clinics, coordinates) to logged-out visitors, so there is
 // nothing to put on the map: do not render the map box at all without located clinics.
 const hasMapData = (treatment.offerings || []).some((o: any) => {
 const lat = Number(o?.latitude);
 const lng = Number(o?.longitude);
 return o?.latitude != null && o?.longitude != null && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
 });
 const mapVisible = showMap && hasMapData;

 return (
 <div className="min-h-screen bg-white text-gray-900">
 {/* Split Hero Section - Compact Version */}
 <div className={heroContainer(mapVisible)}>
 {/* Left: Info Card */}
 <motion.div 
 layout
 className={infoSide(mapVisible)}
 >
 <div className={glassOverlay} />
 <motion.img 
 layout
 src={(imgError || !treatment.imageUrl || treatment.imageUrl.includes('placehold')) ? getFallbackImage(treatment.name) : getImageUrl(treatment.imageUrl)} 
 className={treatmentCardImage}
 alt={treatment.name}
 onError={() => setImgError(true)}
 />
 <div className="p-5 sm:p-8 md:p-12 flex flex-col justify-center flex-1 relative z-10">
 <div className="flex items-center justify-between mb-4">
 <motion.div layout>
 <span className="text-[9px] font-black text-[#CBFF38] uppercase tracking-[0.4em] mb-2 block opacity-70">
 {treatment.category || 'Aesthetic Protocol'}
 </span>
 <h1 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tighter text-white leading-[0.85]">
 {treatment.name}
 </h1>
 </motion.div>
 
 {/* Toggle Map Button */}
 {hasMapData && <button
 onClick={() => setShowMap(!showMap)}
 className="size-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[#CBFF38] hover:bg-[#CBFF38] hover:text-black transition-all group hidden lg:flex"
 title={showMap ?"Hide Map" :"Show Map"}
 >
 {showMap ? <Layout size={18} /> : <MapIcon size={18} />}
 </button>}
 </div>


 <p className="text-[11px] md:text-xs text-gray-400 leading-relaxed mb-6 max-w-lg">
 {treatment.shortDescription ||"Precision clinical implementation with results optimized for individual anatomical structures."}
 </p>


 <div className="flex flex-wrap gap-3 mt-auto">
 <button 
 onClick={() => {
 const element = document.getElementById('clinics-list');
 element?.scrollIntoView({ behavior: 'smooth' });
 }}
 className="w-full sm:w-auto px-6 sm:px-8 h-12 bg-[#CBFF38] text-black rounded-xl font-black text-[10px] uppercase tracking-[0.2em] hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 shadow-lg"
 >
 {getPreferredLanguage() === 'el' ? 'Βρείτε Ιατρούς' : 'Find Clinicians'} <ChevronRight size={14} />
 </button>
 
 {!showMap && hasMapData && (
 <button
 onClick={() => setShowMap(true)}
 className="px-6 h-12 bg-white/5 border border-white/10 text-white rounded-xl font-black text-[9px] uppercase tracking-[0.2em] hover:bg-white/10 transition-all flex lg:hidden items-center justify-center gap-2"
 >
 <MapIcon size={14} /> Show Radar
 </button>
 )}
 </div>
 </div>
 </motion.div>

 {/* Right: Map */}
 <AnimatePresence>
 {mapVisible && (
 <motion.div 
 initial={{ width: 0, opacity: 0 }}
 animate={{ width: 'auto', opacity: 1 }}
 exit={{ width: 0, opacity: 0 }}
 transition={{ duration: 0.6, ease: [0.4, 0, 0.2, 1] }}
 className={mapSide}
 >
 <ClinicMap 
 clinics={treatment.offerings?.map(o => ({
 ...o,
 id: o.clinicId,
 name: o.clinicName,
 latitude: o.latitude,
 longitude: o.longitude
 })) || []} 
 />
 </motion.div>
 )}
 </AnimatePresence>
 </div>

 {/* Clinic List - Practitioners First */}
 <section id="clinics-list" className="py-8 sm:py-16 bg-white">
 <div className="container mx-auto px-4 sm:px-8">
 <div className="mb-6 sm:mb-12">
 <span className="text-[9px] font-black text-lime-600 uppercase tracking-[0.3em] mb-1.5 block">{getPreferredLanguage() === 'el' ? 'Κορυφαία Επιλογή' : 'Premium Selection'}</span>
 <h2 className="text-2xl sm:text-3xl md:text-4xl font-black uppercase tracking-tighter text-gray-900 leading-snug flex flex-wrap items-center gap-2">
 <span>{getPreferredLanguage() === 'el' ? 'Πιστοποιημένοι' : 'Verified'}</span>
 <span className="text-[#CBFF38] bg-black px-2.5 py-0.5 rounded-lg">{getPreferredLanguage() === 'el' ? 'Ιατροί' : 'Practitioners'}</span>
 </h2>
 </div>
          {!isAuthenticated ? (
            <div className="bg-gradient-to-r from-gray-900 via-black to-gray-900 rounded-[2rem] p-8 sm:p-12 text-center text-white border border-white/10 shadow-2xl">
              <div className="size-14 mx-auto mb-4 rounded-2xl bg-[#CBFF38]/10 border border-[#CBFF38]/30 flex items-center justify-center text-[#CBFF38]">
                <Lock size={24} />
              </div>
              <h3 className="text-xl sm:text-2xl font-black uppercase tracking-tight mb-2">
                {getPreferredLanguage() === 'el' ? 'Συνδεθείτε για να δείτε Ιατρούς & Τιμές' : 'Log In to View Practitioners & Prices'}
              </h3>
              <p className="text-sm text-gray-400 max-w-md mx-auto mb-6">
                {getPreferredLanguage() === 'el'
                  ? 'Για πρόσβαση σε πιστοποιημένες κλινικές, εξειδικευμένους ιατρούς και τιμές, παρακαλούμε συνδεθείτε.'
                  : 'To access verified aesthetic clinics, expert practitioners, and real-time treatment prices, please log in.'}
              </p>
              <button
                onClick={() => navigate(`/login?redirect=${encodeURIComponent(`/treatment/${id}`)}`)}
                className="px-8 py-3.5 bg-[#CBFF38] text-black font-black uppercase text-xs tracking-[0.2em] rounded-xl hover:bg-white transition-all shadow-lg inline-flex items-center gap-2"
              >
                {getPreferredLanguage() === 'el' ? 'Σύνδεση / Εγγραφή' : 'Log In / Register'} <ChevronRight size={14} />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {treatment.offerings && treatment.offerings.length > 0 ? (
                treatment.offerings.map((offering: any, idx: number) => (
                  <motion.div 
                    key={offering.clinicId}
                    initial={{ opacity: 0, y: 15 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: idx * 0.1 }}
                    className="bg-white p-5 sm:p-8 rounded-[2rem] border border-gray-100 hover:border-[#CBFF38] transition-all hover:-translate-y-1 group shadow-sm flex flex-col"
                  >
                    <div className="flex flex-col sm:flex-row justify-between items-start mb-6 gap-3 sm:gap-0">
                      <div className="w-full sm:max-w-[65%]">
                        <h4 className="text-lg sm:text-xl font-black tracking-tight text-gray-900 group-hover:text-[#CBFF38] transition-colors leading-tight mb-2">
                          {offering.clinicName}
                        </h4>
                        <div className="flex flex-col gap-1.5 text-[11px] font-bold text-gray-500">
                          <div className="flex items-start gap-1.5">
                            <MapPin size={12} className="text-[#84cc16] shrink-0 mt-0.5" />
                            <span className="leading-snug">{offering.location}</span>
                          </div>
                          <a
                            href={
                              offering.googleMapsUrl ||
                              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${offering.clinicName || ''} ${offering.location || ''}`.trim())}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-lime-700 hover:text-black underline w-fit"
                          >
                            {getPreferredLanguage() === 'el' ? 'Προβολή στους Χάρτες Google ↗' : 'View on Google Maps ↗'}
                          </a>
                        </div>
                      </div>
                      <div className="text-left sm:text-right flex flex-row sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto mt-2 sm:mt-0">
                        <div className="flex items-center justify-end text-xl sm:text-2xl font-black text-gray-900 leading-none mb-0 sm:mb-1">
                          <Euro size={16} className="text-[#CBFF38]" /> {offering.price}
                        </div>
                        <span className="text-[8px] font-black text-gray-400 uppercase tracking-widest">{offering.durationMinutes}'</span>
                      </div>
                    </div>

                     <button 
                      onClick={() => navigate(`/appointment/booking?clinicId=${offering.clinicId}&serviceIds=${offering.bookingServiceId || offering.id}`)}
                      className="w-full h-14 bg-[#121212] text-[#CBFF38] rounded-xl font-black text-[10px] uppercase tracking-[0.3em] hover:bg-[#CBFF38] hover:text-black transition-all shadow-md active:scale-95 flex items-center justify-center gap-2"
                    >
                      {getPreferredLanguage() === 'el' ? 'Κλείστε Ραντεβού' : 'Initiate Booking'} <ChevronRight size={14} />
                    </button>
                  </motion.div>
                ))
              ) : (
                <div className="col-span-full py-12 text-center text-gray-400 font-bold uppercase text-xs tracking-widest">
                  {getPreferredLanguage() === 'el' ? 'Δεν υπάρχουν διαθέσιμοι πιστοποιημένοι ιατροί αυτή τη στιγμή.' : 'No verified practitioners currently available for this protocol.'}
                </div>
              )}
            </div>
          )}

          {/* Medical Assessment Price Notice */}
          <div className="mt-8 p-4 rounded-2xl bg-gray-50 border border-gray-100 flex items-center gap-3">
            <Info size={16} className="text-gray-400 shrink-0" />
            <p className="text-[11px] text-gray-500 font-medium leading-relaxed">
              {getPreferredLanguage() === 'el'
                ? '* Το τελικό κόστος της θεραπείας ενδέχεται να διαφέρει ανάλογα με το θεραπευτικό πλάνο που θα καθοριστεί μετά από ιατρική αξιολόγηση.'
                : '* Final treatment cost may vary depending on the treatment plan determined following a medical assessment.'}
            </p>
          </div>
        </div>
      </section>

      {/* In-depth Description - Moved Down */}
 <section className="py-12 bg-[#FAFAFA] border-b border-gray-100">
 <div className="container mx-auto px-4 sm:px-8 max-w-4xl">
 <div className="flex items-center gap-4 mb-6">
 <div className="h-px bg-gray-200 flex-1"></div>
 <h3 className="text-[9px] font-black uppercase tracking-[0.4em] text-[#CBFF38] bg-black px-3 py-1 rounded-md shrink-0">
 {getPreferredLanguage() === 'el' ? 'Αναλυτική Περιγραφή' : 'In-depth Protocol'}
 </h3>
 <div className="h-px bg-gray-200 flex-1"></div>
 </div>
 <p className="text-base sm:text-lg md:text-xl font-medium text-gray-800 leading-relaxed text-left whitespace-pre-wrap">
 {treatment.fullDescription}
          </p>

          {/* Medical Assessment Notice */}
          <div className="mt-10 p-6 rounded-2xl bg-white border border-gray-200/80 shadow-sm flex items-start gap-4">
            <div className="size-10 rounded-xl bg-black text-[#CBFF38] flex items-center justify-center shrink-0 mt-0.5">
              <Shield size={20} />
            </div>
            <div className="space-y-1">
              <h4 className="text-xs font-black uppercase tracking-wider text-gray-900">
                {getPreferredLanguage() === 'el' ? 'Ιατρική Αξιολόγηση' : 'Medical Assessment'}
              </h4>
              <p className="text-xs sm:text-sm text-gray-600 font-medium leading-relaxed">
                {getPreferredLanguage() === 'el'
                  ? 'Η καταλληλότητα της θεραπείας και το τελικό θεραπευτικό πλάνο καθορίζονται από τον θεράποντα ιατρό μετά από εξατομικευμένη ιατρική αξιολόγηση.'
                  : 'Treatment suitability and the final treatment plan are determined by the treating physician following an individual medical assessment.'}
              </p>
            </div>
          </div>

          {/* Scientific Review Metadata */}
          <div className="mt-6 pt-4 border-t border-gray-200/60 flex flex-col gap-3">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-gray-900 flex items-center gap-2">
              <span className="size-2 rounded-full bg-[#CBFF38]"></span> {getPreferredLanguage() === 'el' ? 'ΕΠΙΣΤΗΜΟΝΙΚΟΣ ΕΛΕΓΧΟΣ' : 'SCIENTIFIC REVIEW'}
            </h4>
            <p className="text-[11px] text-gray-500 font-medium leading-relaxed">
              {getPreferredLanguage() === 'el'
                ? 'Το ενημερωτικό περιεχόμενο έχει ελεγχθεί από την Επιστημονική Επιτροπή της BeautyDoctors. Η καταλληλότητα της θεραπείας αξιολογείται εξατομικευμένα από τον θεράποντα ιατρό πριν από την πραγματοποίηση οποιασδήποτε πράξης.'
                : 'The informational content has been reviewed by the BeautyDoctors Scientific Board. The suitability of the treatment is assessed individually by the treating physician before any procedure is performed.'}
            </p>
            <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider mt-1">
              <span>{getPreferredLanguage() === 'el' ? <>Τελευταίος έλεγχος: <strong className="text-gray-900">Σεπτέμβριος 2026</strong></> : <>Last reviewed: <strong className="text-gray-900">September 2026</strong></>}</span>
              {/* Once the Medical Director is appointed: Scientific review: Dr. [NAME], [SPECIALTY] */}
            </div>
          </div>
        </div>
      </section>
 </div>
 );
};

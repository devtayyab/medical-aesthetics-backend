import React, { useState } from"react";
import { createPortal } from"react-dom";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import type { RootState } from "@/store";
import { MapPin, ChevronRight, Info, Heart, Sparkles, ArrowRight, X, Image as ImageIcon, Building2, Lock } from "lucide-react";
import type { Treatment } from "@/types";
import { motion, AnimatePresence } from"framer-motion";
import { css } from"@emotion/css";

import { getImageUrl } from "@/utils/imageUrl";
import { getPreferredLanguage } from "@/utils/language";

// Assets
import BotoxImg from"@/assets/Botox.jpg";
import RhinoplastyElite from"@/assets/Treatments/rhinoplasty_elite.png";
import BotoxElite from"@/assets/Treatments/botox_elite.png";
import HairElite from"@/assets/Treatments/hair_transplant_elite.png";
import FillersElite from"@/assets/Treatments/fillers_elite.png";
import EyesElite from"@/assets/Treatments/eyes_surgery_elite.png";
import RejuvenationElite from"@/assets/Treatments/rejuvenation_elite.png";
import PrpElite from"@/assets/Treatments/prp_therapy_elite.png";
import BeardElite from"@/assets/Treatments/beard_transplant_elite.png";

export interface TreatmentCardProps {
 treatment: Treatment;
 onSelect?: (treatment: Treatment) => void;
}

const explanationModalStyle = css`
 background: white;
 width: 100%;
 max-width: 600px;
 border-radius: 40px;
 overflow: hidden;
 box-shadow: 0 100px 200px rgba(0,0,0,0.2);
 border: 1px solid rgba(0,0,0,0.05);
`;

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

export const TreatmentCard: React.FC<TreatmentCardProps> = ({
 treatment,
 onSelect,
}) => {
 const navigate = useNavigate();
 const { isAuthenticated } = useSelector((state: RootState) => state.auth);
 const [showExplanation, setShowExplanation] = useState(false);
 const [imgError, setImgError] = useState(false);
 const isGreek = getPreferredLanguage() === "el";

 const handleClick = () => {
 onSelect?.(treatment);
 };

 // Smart image resolution
 const resolveImageUrl = () => {
 if (imgError) return getFallbackImage(treatment.name);
 
 // If it's a known placeholder or empty, use our elite fallbacks
 if (!treatment.imageUrl || treatment.imageUrl.includes('placehold')) {
 return getFallbackImage(treatment.name);
 }
 
 return getImageUrl(treatment.imageUrl);
 };

 const imageUrl = resolveImageUrl();

 return (
 <>
 <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        whileHover={{ y: -8 }}
        className="group relative cursor-pointer overflow-hidden rounded-3xl bg-[#FDFDFD] border border-gray-100 shadow-xl transition-all duration-500 h-full flex flex-col justify-between"
        onClick={handleClick}
      >
        <div className="flex flex-col h-full justify-between">
          {/* Text Content Top with Fixed Unified Dimensions */}
          <div className="p-6 sm:p-7 pb-4 flex flex-col justify-start">
            <div className="flex items-center gap-1.5 text-[10px] font-black text-lime-600 uppercase tracking-[0.2em] mb-2 min-h-[1.25rem]">
              <Sparkles size={12} className="shrink-0 text-lime-500" />
              <span className="truncate">{treatment.category || (isGreek ? "Κλινική Θεραπεία" : "Clinical Treatment")}</span>
            </div>
            <h3 className="text-lg sm:text-xl font-black tracking-tight text-gray-900 leading-snug mb-2 group-hover:text-lime-600 transition-colors line-clamp-2 min-h-[3.25rem] flex items-center">
              {treatment.name}
            </h3>
            <p className="text-[11px] sm:text-[12px] font-medium text-gray-500 leading-relaxed max-w-[90%] sm:max-w-[85%] line-clamp-2 min-h-[2.5rem]">
              {treatment.shortDescription || (isGreek
                ? "Ανακαλύψτε την εξειδικευμένη κλινική μας προσέγγιση με σύγχρονη τεχνολογία και ιατρική φροντίδα."
                : "Experience our premium clinical approach with state-of-the-art technology and expert care.")}
            </p>
          </div>

          {/* Primary Image with strict height & absolute positioning so portrait images never stretch */}
          <div className="relative w-full aspect-[4/3] h-[220px] sm:h-[240px] overflow-hidden m-0 rounded-t-2xl bg-slate-100 mt-auto">
            <img
              src={imageUrl}
              alt={treatment.name}
              onError={() => setImgError(true)}
              className={`absolute inset-0 w-full h-full object-cover transition-transform duration-1000 group-hover:scale-110 ${imgError ? 'opacity-50' : ''}`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent"></div>
            
            {/* Primary Action Button: Always View Treatment */}
            <div className="absolute bottom-5 left-5 z-10 flex items-center gap-2">
              <button 
                onClick={(e) => { e.stopPropagation(); handleClick(); }}
                className="flex items-center gap-2 bg-[#CBFF38]/20 backdrop-blur-xl border border-[#CBFF38]/40 text-[#CBFF38] px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-[0.2em] hover:bg-[#CBFF38] hover:text-black transition-all shadow-2xl"
              >
                <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
                {isGreek ? "Προβολή Θεραπείας" : "View Treatment"}
              </button>
            </div>

            {/* Secondary Action: Compare Clinics Badge only when 2+ clinics exist */}
            {(treatment as any).clinicsCount > 1 && (
              <div className="absolute bottom-5 right-5 z-10">
                <button
                  onClick={(e) => { e.stopPropagation(); handleClick(); }}
                  className="flex items-center gap-1.5 bg-black/50 hover:bg-black/80 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/20 text-white hover:text-[#CBFF38] hover:border-[#CBFF38]/40 transition-all cursor-pointer shadow-lg"
                  title={isGreek ? "Σύγκριση κλινικών που προσφέρουν αυτή τη θεραπεία" : "Compare clinics offering this treatment"}
                >
                  <Building2 size={11} className="text-[#CBFF38]" />
                  <span className="text-[9px] font-black uppercase tracking-wider">
                    {isGreek
                      ? `Σύγκριση ${(treatment as any).clinicsCount} Κλινικών`
                      : `Compare ${(treatment as any).clinicsCount} Clinics`}
                  </span>
                </button>
              </div>
            )}

            {/* Price Tag - Top Right Overlay */}
            <div className="absolute top-5 right-5 text-right z-10">
              <div className="bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10">
                {isAuthenticated ? (
                  <>
                    <p className="text-[8px] font-black text-[#CBFF38] uppercase tracking-[0.2em] mb-0.5">
                      {(treatment as any).fromPrice > 0
                        ? ((isGreek ? treatment.priceLabel : (treatment.priceLabelEn || treatment.priceLabel)) || (isGreek ? "Ξεκινά από" : "Starts From"))
                        : (isGreek ? "Θεραπεία" : "Treatment")}
                    </p>
                    <p className="text-lg sm:text-xl font-black text-white tracking-tighter leading-none">
                      {(treatment as any).fromPrice > 0 ? `€${(treatment as any).fromPrice}` : (isGreek ? "Διαθέσιμο" : "Available")}
                    </p>
                  </>
                ) : (
                  <button
                    onClick={(e) => { e.stopPropagation(); navigate(`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`); }}
                    className="flex items-center gap-1.5 text-[9px] font-black uppercase text-[#CBFF38] hover:underline"
                    title={isGreek ? "Απαιτείται σύνδεση για προβολή τιμών" : "Login required to view prices"}
                  >
                    <Lock size={10} className="text-[#CBFF38]" />
                    <span>{isGreek ? "Συνδεθείτε για τιμή" : "Login for price"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Decorative Heart Element */}
          <div className="absolute top-7 right-7">
            <div className="size-9 bg-gray-50 rounded-2xl flex items-center justify-center text-gray-300 group-hover:bg-[#CBFF38] group-hover:text-black transition-all">
              <Heart size={16} />
            </div>
          </div>
        </div>
      </motion.div>

 {/* Elite Explanation Modal */}
 <AnimatePresence>
 {showExplanation && (
 <div className="fixed inset-0 z-[10000] flex items-center justify-center p-6 pb-20">
 <motion.div 
 initial={{ opacity: 0 }} 
 animate={{ opacity: 1 }} 
 exit={{ opacity: 0 }}
 onClick={() => setShowExplanation(false)}
 className="absolute inset-0 bg-black/80 backdrop-blur-md" 
 />
 <motion.div 
 initial={{ opacity: 0, y: 40, scale: 0.95 }}
 animate={{ opacity: 1, y: 0, scale: 1 }}
 exit={{ opacity: 0, y: 40, scale: 0.95 }}
 className={explanationModalStyle}
 >
 <div className="relative h-64 bg-gray-50">
 <img src={imageUrl} alt={treatment.name} className="w-full h-full object-cover object-center" />
 <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-transparent" />
 <button onClick={() => setShowExplanation(false)} className="absolute top-6 right-6 size-12 bg-black text-[#CBFF38] rounded-2xl flex items-center justify-center"><X size={20} /></button>
 </div>
 <div className="p-6 sm:p-10 -mt-8 sm:-mt-10 relative">
 <span className="bg-[#CBFF38] text-black px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest mb-4 inline-block">{treatment.category}</span>
 <h3 className="text-3xl sm:text-4xl font-black tracking-tighter text-gray-900 mb-4">{treatment.name}</h3>
 <p className="text-xs sm:text-sm text-gray-500 leading-relaxed mb-6 sm:8">{treatment.fullDescription || treatment.shortDescription || (isGreek ? "Οι συνεργαζόμενες κλινικές μας προσφέρουν αυτή τη θεραπεία με σύγχρονη ιατρική μεθοδολογία." : "Our clinics offer this premium treatment using state-of-the-art methodology.")}</p>
 <button 
 className="w-full h-14 sm:h-16 bg-[#CBFF38] text-black rounded-2xl text-[12px] font-black uppercase tracking-widest flex items-center justify-center gap-3 hover:bg-black hover:text-[#CBFF38] transition-all"
 onClick={(e) => {
 e.stopPropagation();
 setShowExplanation(false);
 handleClick(); // This triggers onSelect which navigates
 }}
 >
 {isGreek ? "Βρείτε Κλινική" : "Find a Clinic"} <ArrowRight size={18}/>
 </button>
 </div>
 </motion.div>
 </div>
 )}
 </AnimatePresence>
 </>
 );
};

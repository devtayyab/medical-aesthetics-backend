import { promptDialog } from "@/components/molecules/ConfirmDialog";
import React, { useState, useEffect } from"react";
import { useSelector } from"react-redux";
import { Link } from"react-router-dom";
import { css } from"@emotion/css";
import { ChevronRight, Copy, Share2, Gift, Users, ArrowRight, Minus, Plus, Sparkles, CheckCircle } from"lucide-react";
import type { RootState } from"@/store";
import { motion, AnimatePresence } from"framer-motion";
import { userAPI } from"@/services/api";
import { useLanguage } from "@/hooks/useLanguage";

// Use the user's provided hero image for referral page
import HeroBg from"@/assets/invite_friend_bg.png";

const sectionStyles = css`
 min-height: 100vh;
 background: radial-gradient(circle at top right, rgba(203, 255, 56, 0.05), transparent), #FFFFFF;
`;

const heroSection = css`
 position: relative;
 min-height: 240px;
 @media (min-width: 640px) {
 height: 380px;
 }
 @media (min-width: 1024px) {
 height: 520px;
 }
 width: 100%;
 display: flex;
 align-items: flex-start;
 padding-top: 24px;
 @media (min-width: 640px) {
 padding-top: 60px;
 }
 overflow: hidden;
 
 &::after {
 content: '';
 position: absolute;
 inset: 0;
 background: linear-gradient(to right, rgba(255,255,255,0.7) 0%, rgba(255,255,255,0.3) 50%, transparent 90%);
 z-index: 1;
 }

 @media (max-width: 640px) {
 &::after {
 background: linear-gradient(to top, rgba(255,255,255,1) 15%, rgba(255,255,255,0.9) 75%, transparent 100%);
 }
 }
`;

const glassCard = css`
 background: white;
 border-radius: 20px;
 box-shadow: 0 20px 80px rgba(0, 0, 0, 0.04);
 border: 1px solid #F1F5F9;
 position: relative;
 overflow: hidden;
 @media (min-width: 640px) {
 border-radius: 40px;
 }
`;

export const InviteFriend: React.FC = () => {
 const { isGreek } = useLanguage();
 const { user } = useSelector((state: RootState) => state.auth);
 const [stats, setStats] = useState<any>(null);
 const [loading, setLoading] = useState(false);

 useEffect(() => {
 const fetchStats = async () => {
 try {
 setLoading(true);
 const res = await userAPI.getReferralStats();
 setStats(res.data);
 } catch (err) {
 console.error("Failed to fetch referral stats:", err);
 } finally {
 setLoading(false);
 }
 };
 fetchStats();
 }, []);

 const referralCode = stats?.referralCode || (user as any)?.referralCode ||"ELITE5";
 const inviteLink = `${window.location.origin}/register?ref=${referralCode}`;
 const userName = user?.firstName || (isGreek ? 'Ένα μέλος' : 'A friend');
 const inviteMessage = isGreek
 ? `${userName} σας προσκαλεί στο Beauty Doctors! \nΕγγραφείτε τώρα και κερδίστε έκπτωση €5 στην πρώτη σας θεραπεία αισθητικής.\n ${inviteLink}`
 : `${userName} has invited you to join Beauty Doctors! \nRegister now and get €5 off your first aesthetic treatment.\n ${inviteLink}`;

 const [faqOpen, setFaqOpen] = useState<number | null>(0);
 const [copied, setCopied] = useState(false);

 const copyToClipboard = async () => {
 try {
 if (navigator.clipboard && window.isSecureContext) {
 await navigator.clipboard.writeText(inviteMessage);
 } else {
 // Fallback for HTTP or older browsers
 const textArea = document.createElement('textarea');
 textArea.value = inviteMessage;
 textArea.style.position = 'fixed';
 textArea.style.left = '-9999px';
 textArea.style.top = '-9999px';
 document.body.appendChild(textArea);
 textArea.focus();
 textArea.select();
 document.execCommand('copy');
 document.body.removeChild(textArea);
 }
 setCopied(true);
 setTimeout(() => setCopied(false), 2500);
 } catch {
 await promptDialog({ message: isGreek ? 'Αντιγράψτε το μήνυμα πρόσκλησής σας:' : 'Copy your invitation message:', defaultValue: inviteMessage, multiline: true });
 }
 };

 const shareOnWhatsApp = () => {
 const encoded = encodeURIComponent(inviteMessage);
 window.open(`https://wa.me/?text=${encoded}`, '_blank');
 };

 const toggleFAQ = (index: number) => {
 setFaqOpen(faqOpen === index ? null : index);
 };

 const faqs = [
 {
 q: isGreek ?"Πώς κερδίζω το μπόνους των €5;" :"How do I earn the €5 bonus?",
 a: isGreek
 ?"Μοιραστείτε τον προσωπικό σας σύνδεσμο πρόσκλησης. Όταν ο φίλος σας εγγραφεί και ολοκληρώσει την πρώτη του κράτηση, λαμβάνετε και οι δύο €5 σε πόντους επιβράβευσης."
 :"Just share your unique referral link. When they register and complete their first booking, both of you receive €5 in loyalty points.",
 },
 {
 q: isGreek ?"Υπάρχει όριο στις προσκλήσεις;" :"Is there a limit to invitations?",
 a: isGreek
 ?"Δεν υπάρχει όριο! Προσκαλέστε όσους φίλους θέλετε και κερδίζετε επιβράβευση για κάθε επιτυχημένη κράτηση."
 :"No limit! Invite as many friends as you want and keep earning rewards for each successful booking.",
 },
 {
 q: isGreek ?"Πότε θα δω το μπόνους;" :"When will I see the bonus?",
 a: isGreek
 ?"Οι πόντοι πιστώνονται μόλις το πρώτο ραντεβού του φίλου σας σημειωθεί ως ολοκληρωμένο."
 :"Points are credited as soon as your friend's first appointment is marked as completed.",
 },
 ];

 return (
 <div className={sectionStyles}>
 {/* Immersive Hero */}
 <div className={heroSection}>
 <div className="absolute inset-0 z-0">
 <img
 src={HeroBg}
 style={{ objectPosition: 'center 40%' }}
 className="w-full h-full object-cover"
 alt="Referral Hero"
 />
 </div>

 <div className="container mx-auto px-4 sm:px-8 relative z-10">
 <div className="max-w-4xl">
 <div className="flex items-center gap-2 sm:gap-3 mb-3 sm:mb-6 text-gray-400 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.15em] sm:tracking-[0.2em]">
 <Link to="/my-account" className="text-gray-900 border-b border-gray-900 pb-0.5">{isGreek ?"Λογαριασμός" :"ACCOUNT"}</Link>
 <ChevronRight size={12} className="text-lime-600" />
 <span className="text-lime-600 font-extrabold">{isGreek ?"Πρόγραμμα προσκλήσεων" :"REFERRAL PROGRAM"}</span>
 </div>

 <h1 className="text-2xl sm:text-5xl md:text-7xl font-black uppercase tracking-tighter leading-tight sm:leading-none text-gray-900">
 {isGreek ?"Προσκαλέστε φίλους" :"INVITE FRIENDS"} <span className="text-[#84cc16] sm:text-[#CBFF38]">{isGreek ?"Κερδίστε €5" :"EARN €5"}</span>
 </h1>

 <p className="text-gray-600 mt-2 sm:mt-6 font-semibold text-xs sm:text-lg max-w-lg leading-snug sm:leading-relaxed">
 {isGreek
 ?"Μοιραστείτε την εμπειρία με τους δικούς σας ανθρώπους. Λαμβάνετε και οι δύο πίστωση €5 όταν ο φίλος σας ολοκληρώσει την πρώτη του θεραπεία αισθητικής."
 :"Share the excellence with your inner circle. Both of you receive a €5 credit when they complete their first aesthetic treatment."}
 </p>
 </div>
 </div>
 </div>

 <div className="max-w-6xl mx-auto px-3 sm:px-8 relative z-20 -mt-[30px] sm:-mt-[100px] lg:-mt-[170px]">
 <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 sm:gap-8 mb-12 sm:mb-20">

 {/* Main Action Card */}
 <motion.div
 initial={{ opacity: 0, y: 30 }}
 animate={{ opacity: 1, y: 0 }}
 className={`${glassCard} lg:col-span-3`}
 >
 <div className="p-4 sm:p-10 md:p-16">
 <div className="mb-6 sm:mb-12 flex items-start sm:items-center justify-between gap-3 sm:gap-4">
 <div>
 <h3 className="text-lg sm:text-3xl font-black uppercase text-gray-900 mb-1 sm:mb-2 tracking-tight">{isGreek ?"Προσωπικός σύνδεσμος" :"Personal Link"}</h3>
 <p className="text-[10px] sm:text-[11px] font-bold text-gray-400 uppercase tracking-widest leading-relaxed">{isGreek ?"Ο δικός σας σύνδεσμος για κοινή επιβράβευση" :"Your unique gateway to shared rewards"}</p>
 </div>
 <div className="size-11 sm:size-16 rounded-xl sm:rounded-2xl bg-[#CBFF38] flex items-center justify-center text-black shrink-0">
 <Gift className="size-5 sm:size-7" />
 </div>
 </div>

 <div className="flex flex-col gap-6">
 {/* Message preview box */}
 <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-2xl sm:rounded-3xl px-4 sm:px-8 py-4 group hover:border-[#CBFF38] transition-all relative">
 <p className="text-xs font-bold text-gray-700 leading-relaxed whitespace-pre-line pr-8">
 {isGreek ? (
 <>
 {userName} σας προσκαλεί στο <span className="notranslate">Beauty Doctors</span>!{'\n'}
 Εγγραφείτε τώρα και κερδίστε έκπτωση €5 στην πρώτη σας θεραπεία αισθητικής.{'\n'}
 </>
 ) : (
 <>
 {userName} has invited you to join <span className="notranslate">Beauty Doctors</span>!{'\n'}
 Register now and get €5 off your first aesthetic treatment.{'\n'}
 </>
 )}
 {inviteLink}
 </p>
 <button
 onClick={copyToClipboard}
 className="absolute top-4 right-4 text-gray-300 hover:text-black transition-colors"
 title={isGreek ?"Αντιγραφή μηνύματος" :"Copy message"}
 >
 <Copy size={18} />
 </button>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <button
 onClick={copyToClipboard}
 className={`h-14 rounded-[18px] flex items-center justify-center gap-3 font-black uppercase text-xs tracking-[0.2em] transition-all shadow-xl active:scale-95 ${copied ? 'bg-[#CBFF38] text-black' : 'bg-black text-[#CBFF38] hover:bg-gray-900'
 }`}
 >
 {copied ? <CheckCircle size={18} /> : <Copy size={18} />}
 {copied ? (isGreek ? 'Αντιγράφηκε!' : 'Copied!') : (isGreek ? 'Αντιγραφή μηνύματος' : 'Copy Message')}
 </button>
 <button
 onClick={shareOnWhatsApp}
 className="h-14 rounded-[18px] flex items-center justify-center gap-3 font-black uppercase text-xs tracking-[0.2em] transition-all bg-[#25D366] text-white hover:bg-[#1ebe5d] shadow-xl active:scale-95"
 >
 <Share2 size={18} />
 WhatsApp
 </button>
 </div>
 </div>

 <div className="mt-10 sm:mt-16 pt-8 sm:pt-12 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8">
 <div className="text-center">
 <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3">{isGreek ?"Σύνολο προσκλήσεων" :"Total Invited"}</p>
 <div className="text-4xl font-black text-gray-900">
 {loading ?"..." : stats?.totalInvited ?? 0}
 </div>
 </div>
 <div className="text-center">
 <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3">{isGreek ?"Σε εκκρεμότητα" :"Pending"}</p>
 <div className="text-4xl font-black text-gray-900">
 {loading ?"..." : stats?.pending ?? 0}
 </div>
 </div>
 <div className="text-center">
 <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3">{isGreek ?"Συνολικά κέρδη" :"Total Earned"}</p>
 <div className="text-4xl font-black text-[#CBFF38]">
 €{loading ?"..." : (stats?.totalEarnedCash ?? 0).toFixed(2)}
 </div>
 </div>
 </div>
 </div>

 {/* Visual accent */}
 <div className="absolute right-0 bottom-0 opacity-5 -mb-8 -mr-8">
 <Users size={200} />
 </div>
 </motion.div>

 {/* How it Works / FAQ */}
 <div className="lg:col-span-2 space-y-8">
 <div className={`${glassCard} p-6 sm:p-12 bg-gray-50 border-gray-100 relative overflow-hidden`}>
 <div className="relative z-10">
 <h4 className="text-xl font-black uppercase text-gray-900 mb-8 flex items-center gap-3">
 {isGreek ?"Πώς λειτουργεί" :"Process Excellence"}
 </h4>
 <div className="space-y-8">
 {[
 { step:"01", text: isGreek ?"Προσκαλέστε έναν φίλο με τον σύνδεσμό σας." :"Invite a friend with your link." },
 { step:"02", text: isGreek ?"Ο φίλος σας ολοκληρώνει την πρώτη του θεραπεία." :"They complete their first treatment." },
 { step:"03", text: isGreek ?"Λαμβάνετε αυτόματα €5 για κάθε φίλο." :"Receive €5 automatically per friend." }
 ].map((s, i) => (
 <div key={i} className="flex gap-5">
 <span className="text-[10px] font-black text-[#CBFF38] bg-black size-6 rounded-full flex items-center justify-center shrink-0">{s.step}</span>
 <p className="text-[11px] font-black text-gray-600 uppercase tracking-wide leading-tight mt-1">{s.text}</p>
 </div>
 ))}
 </div>
 </div>
 <div className="absolute top-0 right-0 p-8 opacity-10">
 <Sparkles size={32} />
 </div>
 </div>

 <div className="space-y-4">
 <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 mb-4 px-2">{isGreek ?"Συχνές ερωτήσεις" :"Common Questions"}</h4>
 <div className="bg-white rounded-[32px] border border-gray-100 divide-y divide-gray-50 overflow-hidden shadow-sm">
 {faqs.map((faq, idx) => (
 <div key={idx} className="group">
 <button
 onClick={() => toggleFAQ(idx)}
 className="w-full flex items-center justify-between gap-3 px-5 sm:px-8 py-6 text-left hover:bg-gray-50/50 transition-colors"
 >
 <span className="text-[11px] font-black uppercase text-gray-900 tracking-tight">{faq.q}</span>
 {faqOpen === idx ? <Minus size={14} className="text-[#CBFF38]" /> : <Plus size={14} className="text-gray-300" />}
 </button>
 <AnimatePresence>
 {faqOpen === idx && (
 <motion.div
 initial={{ height: 0, opacity: 0 }}
 animate={{ height:"auto", opacity: 1 }}
 exit={{ height: 0, opacity: 0 }}
 className="px-5 sm:px-8 pb-6 overflow-hidden"
 >
 <p className="text-xs font-bold text-gray-400 leading-relaxed uppercase tracking-tighter">{faq.a}</p>
 </motion.div>
 )}
 </AnimatePresence>
 </div>
 ))}
 </div>
 </div>
 </div>
 </div>

 <div className="pb-20" />
 </div>
 </div>
 );
};

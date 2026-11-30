import React, { useEffect, useState } from 'react';
import { Gift, Search, Plus, X, Info } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchGiftCardsSummary, fetchGiftCards, generateGiftCard, redeemGiftCardThunk } from '@/store/slices/adminSlice';
import type { AppDispatch, RootState } from '@/store';
import { toast } from 'react-hot-toast';
import { FEATURE_GIFT_CARDS } from '@/config/features';

export const GiftCards: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
 const { giftCards, giftCardsSummary, isLoading } = useSelector((state: RootState) => state.admin);
 const [searchTerm, setSearchTerm] = useState('');

 // Modal state
 const [showModal, setShowModal] = useState(false);
 const [amount, setAmount] = useState('');
 const [recipientEmail, setRecipientEmail] = useState('');

 const [showRedeemModal, setShowRedeemModal] = useState(false);
 const [redeemCode, setRedeemCode] = useState('');
 const [redeemAmount, setRedeemAmount] = useState('');

 const [selectedCard, setSelectedCard] = useState<any>(null);
 const isGreek = typeof window !== 'undefined' && localStorage.getItem('preferredLang') === 'el';
 const t = (el: string, en: string) => (isGreek ? el : en);
 // Gift cards launch later: issuing/redeeming stays disabled until VITE_FEATURE_GIFT_CARDS=true
 const giftCardsLive = FEATURE_GIFT_CARDS;

 useEffect(() => {
 dispatch(fetchGiftCardsSummary());
 dispatch(fetchGiftCards(''));
 }, [dispatch]);

 const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
 const value = e.target.value;
 setSearchTerm(value);
 // Basic debounce could be implemented here
 if (value.length > 2 || value.length === 0) {
 dispatch(fetchGiftCards(value));
 }
 };

 const handleGenerate = () => {
 if (amount && !isNaN(Number(amount))) {
 dispatch(generateGiftCard({
 amount: Number(amount),
 recipientEmail: recipientEmail || undefined
 }));
 setShowModal(false);
 setAmount('');
 setRecipientEmail('');
 }
 };

 const handleRedeem = async () => {
 if (!redeemCode.trim()) return toast.error(t('Εισαγάγετε έναν κωδικό δωροκάρτας.', "Please enter a gift card code."));
 if (!redeemAmount || isNaN(Number(redeemAmount))) return toast.error(t('Εισαγάγετε ένα έγκυρο ποσό προς εξαργύρωση.', "Please enter a valid amount to redeem."));

 try {
 await dispatch(redeemGiftCardThunk({ code: redeemCode.trim(), amount: Number(redeemAmount) })).unwrap();
 toast.success(t('Η δωροκάρτα εξαργυρώθηκε επιτυχώς!', "Gift card redeemed successfully!"));
 setShowRedeemModal(false);
 setRedeemCode('');
 setRedeemAmount('');
 } catch (error: any) {
 toast.error(error?.message || t('Αποτυχία εξαργύρωσης της δωροκάρτας.', "Failed to redeem gift card."));
 }
 };

 return (
 <div className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 lg:px-8">
 <div className="flex flex-col gap-4 md:flex-row md:justify-between md:items-center mb-8">
 <div>
 <h1 className="text-2xl md:text-3xl font-bold text-gray-900">{t('Δωροκάρτες', 'Gift Cards')}</h1>
 <p className="text-sm text-gray-500 mt-1">{t('Διαχείριση όλων των δωροκαρτών, των αγορών και της κατάστασης εξαργύρωσης', 'Manage global gift cards, purchases, and redemption status')}</p>
 </div>
 <div className="flex flex-wrap gap-3">
 <button
 onClick={() => setShowRedeemModal(true)}
 disabled={!giftCardsLive}
 title={!giftCardsLive ? (isGreek ? 'Σύντομα διαθέσιμο' : 'Coming soon') : undefined}
 className="flex items-center gap-2 bg-white border border-gray-200 text-gray-900 px-4 py-2 font-bold rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
 >
 {t('Εξαργύρωση κάρτας', 'Redeem Card')}
 </button>
 <button
 onClick={() => setShowModal(true)}
 disabled={!giftCardsLive}
 title={!giftCardsLive ? (isGreek ? 'Σύντομα διαθέσιμο' : 'Coming soon') : undefined}
 className="flex items-center gap-2 bg-[#CBFF38] text-[#0B1120] px-4 py-2 font-bold rounded-lg hover:bg-[#A3D900] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
 >
 <Plus className="w-5 h-5" /> {t('Έκδοση δωροκάρτας', 'Generate Gift Card')}
 </button>
 </div>
 </div>

 {!giftCardsLive && (
 <div className="mb-8 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
 <Info className="w-5 h-5 shrink-0 mt-0.5" />
 <div>
 <p className="text-sm font-bold uppercase tracking-wide">{isGreek ? 'ΣΥΝΤΟΜΑ ΔΙΑΘΕΣΙΜΟ' : 'Coming soon'}</p>
 <p className="text-sm mt-0.5">
 {isGreek
 ? 'Οι δωροκάρτες δεν είναι ενεργές στην πρώτη έκδοση. Οι πελάτες βλέπουν «Σύντομα διαθέσιμο». Η έκδοση και η εξαργύρωση είναι απενεργοποιημένες μέχρι να ενεργοποιηθεί η λειτουργία (VITE_FEATURE_GIFT_CARDS).'
 : 'Gift cards are not live at launch. Clients see "Coming soon". Issuing and redeeming are disabled until the feature is switched on (VITE_FEATURE_GIFT_CARDS).'}
 </p>
 </div>
 </div>
 )}

 <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
 <div className="bg-white rounded-xl shadow p-6 border border-gray-100 flex items-center justify-between">
 <div>
 <p className="text-sm font-medium text-gray-500 mb-1">{t('Ενεργές κάρτες', 'Active Cards')}</p>
 <p className="text-2xl font-bold text-gray-900">
 {isLoading ? '...' : giftCardsSummary?.activeCards || 0}
 </p>
 </div>
 <div className="p-3 bg-blue-50 text-blue-600 rounded-lg">
 <Gift className="w-6 h-6" />
 </div>
 </div>
 <div className="bg-white rounded-xl shadow p-6 border border-gray-100 flex items-center justify-between">
 <div>
 <p className="text-sm font-medium text-gray-500 mb-1">{t('Συνολική υποχρέωση', 'Total Liability')}</p>
 <p className="text-2xl font-bold text-gray-900">
 {isLoading ? '...' : `€${(giftCardsSummary?.totalLiability || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
 </p>
 </div>
 <div className="p-3 bg-red-50 text-red-600 rounded-lg">
 <Gift className="w-6 h-6" />
 </div>
 </div>
 <div className="bg-white rounded-xl shadow p-6 border border-gray-100 flex items-center justify-between">
 <div>
 <p className="text-sm font-medium text-gray-500 mb-1">{t('Σύνολο εξαργυρώσεων', 'Total Redeemed')}</p>
 <p className="text-2xl font-bold text-gray-900">
 {isLoading ? '...' : `€${((giftCardsSummary as any)?.totalRedeemed || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
 </p>
 </div>
 <div className="p-3 bg-green-50 text-green-600 rounded-lg">
 <Gift className="w-6 h-6" />
 </div>
 </div>
 </div>

 <div className="bg-white rounded-xl shadow border border-gray-100 overflow-hidden">
 <div className="p-4 md:p-6 border-b border-gray-100 flex flex-col gap-4 md:flex-row md:justify-between md:items-center">
 <div>
 <h3 className="text-lg font-bold text-gray-800 mb-1">{t('Εκδοθείσες δωροκάρτες', 'Issued Gift Cards')}</h3>
 <p className="text-sm text-gray-500">{t('Λίστα όλων των δωροκαρτών που έχουν δημιουργηθεί και πωληθεί.', 'List of all gift cards created and sold.')}</p>
 </div>
 <div className="flex border border-gray-200 rounded-lg overflow-hidden max-w-md w-full md:w-72">
 <div className="bg-gray-50 px-3 flex items-center border-r border-gray-200">
 <Search className="w-5 h-5 text-gray-400" />
 </div>
 <input
 type="text"
 placeholder={t('Αναζήτηση κωδικού ή αγοραστή...', 'Search code or buyer...')}
 className="w-full px-4 py-2 outline-none"
 value={searchTerm}
 onChange={handleSearch}
 />
 </div>
 </div>

 <div className="overflow-x-auto">
 <table className="min-w-full divide-y divide-gray-200">
 <thead className="bg-gray-50">
 <tr>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Κωδικός', 'Code')}</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Ημερομηνία', 'Date')}</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Αγοραστής / Παραλήπτης', 'Buyer / Recipient')}</th>
 <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Αρχικό ποσό', 'Original Amount')}</th>
 <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Υπόλοιπο', 'Balance')}</th>
 <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">{t('Κατάσταση', 'Status')}</th>
 </tr>
 </thead>
 <tbody className="bg-white divide-y divide-gray-200">
 {giftCards?.map((card: any) => (
 <tr key={card.id} onClick={() => setSelectedCard(card)} className="cursor-pointer hover:bg-gray-50 transition-colors">
 <td className="px-6 py-4 whitespace-nowrap text-sm font-mono font-medium text-gray-900">
 {card.code}
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
 {new Date(card.createdAt).toLocaleDateString()}
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
 {card.recipientEmail || (card.user ? `${card.user.firstName} ${card.user.lastName}` : t('Ανώνυμος', 'Anonymous'))}
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 text-right">
 €{Number(card.amount).toFixed(2)}
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-gray-900 text-right">
 €{Number(card.balance).toFixed(2)}
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-right text-sm">
 {card.isActive ? (
 <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800">
 {t('Ενεργή', 'Active')}
 </span>
 ) : (
 <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-gray-100 text-gray-500">
 {t('Ανενεργή', 'Inactive')}
 </span>
 )}
 </td>
 </tr>
 ))}
 {(!giftCards || giftCards.length === 0) && !isLoading && (
 <tr>
 <td colSpan={6} className="px-6 py-8 text-center text-sm text-gray-500">
 {t('Δεν βρέθηκαν δωροκάρτες.', 'No gift cards found.')}
 </td>
 </tr>
 )}
 </tbody>
 </table>
 </div>
 </div>

 {/* Generate Gift Card Modal */}
 {showModal && (
 <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center p-4">
 <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6">
 <div className="flex items-center justify-between mb-4">
 <h3 className="text-xl font-bold text-gray-900">{t('Έκδοση δωροκάρτας', 'Generate Gift Card')}</h3>
 <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
 </div>

 <div className="mb-4">
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Ποσό (€)', 'Amount (€)')}</label>
 <input
 type="number"
 min="1"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 placeholder={t('π.χ. 50', 'e.g. 50')}
 value={amount}
 onChange={(e) => setAmount(e.target.value)}
 />
 </div>

 <div className="mb-6">
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Email παραλήπτη (προαιρετικό)', 'Recipient Email (Optional)')}</label>
 <input
 type="email"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 placeholder="recipient@example.com"
 value={recipientEmail}
 onChange={(e) => setRecipientEmail(e.target.value)}
 />
 <p className="text-xs text-gray-500 mt-1">{t('Αφήστε το κενό αν ο παραλήπτης δεν είναι γνωστός ή η αγορά γίνεται με φυσική παρουσία.', 'Leave blank if the recipient is unknown or purchasing physically.')}</p>
 </div>

 <div className="flex justify-end gap-3 mt-6">
 <button
 onClick={() => setShowModal(false)}
 className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
 >
 {t('Ακύρωση', 'Cancel')}
 </button>
 <button
 onClick={handleGenerate}
 disabled={!amount || isNaN(Number(amount))}
 className="px-4 py-2 bg-[#0B1120] text-white font-bold rounded-lg hover:bg-[#1f2937] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
 >
 {t('Έκδοση', 'Generate')}
 </button>
 </div>
 </div>
 </div>
 )}
 {/* Redeem Gift Card Modal */}
 {showRedeemModal && (
 <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center p-4">
 <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6">
 <div className="flex items-center justify-between mb-4">
 <h3 className="text-xl font-bold text-gray-900">{t('Εξαργύρωση δωροκάρτας', 'Redeem Gift Card')}</h3>
 <button onClick={() => setShowRedeemModal(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
 </div>

 <div className="mb-4">
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Κωδικός δωροκάρτας', 'Gift Card Code')}</label>
 <input
 type="text"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500 font-mono uppercase"
 placeholder="ABCD-1234"
 value={redeemCode}
 onChange={(e) => setRedeemCode(e.target.value.toUpperCase())}
 />
 </div>

 <div className="mb-6">
 <label className="block text-sm font-medium text-gray-700 mb-1">{t('Ποσό προς εξαργύρωση (€)', 'Amount to Redeem (€)')}</label>
 <input
 type="number"
 min="0.01"
 step="0.01"
 className="w-full border border-gray-300 rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-blue-500"
 placeholder={t('π.χ. 25.50', 'e.g. 25.50')}
 value={redeemAmount}
 onChange={(e) => setRedeemAmount(e.target.value)}
 />
 </div>

 <div className="flex justify-end gap-3 mt-6">
 <button
 onClick={() => setShowRedeemModal(false)}
 className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
 >
 {t('Ακύρωση', 'Cancel')}
 </button>
 <button
 onClick={handleRedeem}
 disabled={!redeemCode || !redeemAmount || isNaN(Number(redeemAmount))}
 className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
 >
 {t('Εξαργύρωση', 'Redeem')}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* View Gift Card Details Modal */}
 {selectedCard && (
 <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center p-4">
 <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
 <div className="flex items-center justify-between mb-6">
 <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
 <Info className="w-5 h-5 text-blue-500" />
 {t('Στοιχεία δωροκάρτας', 'Gift Card Details')}
 </h3>
 <button onClick={() => setSelectedCard(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
 </div>

 <div className="space-y-4">
 <div className="bg-gray-50 rounded-lg p-4 border border-gray-100">
 <p className="text-sm font-medium text-gray-500 mb-1">{t('Κωδικός δωροκάρτας', 'Gift Card Code')}</p>
 <p className="text-xl font-mono font-bold text-gray-900 tracking-wider">{selectedCard.code}</p>
 </div>

 <div className="grid grid-cols-2 gap-4">
 <div className="bg-gray-50 rounded-lg p-4 border border-gray-100">
 <p className="text-xs font-medium text-gray-500 mb-1">{t('Αγοράστηκε από', 'Purchased By')}</p>
 <p className="text-sm font-bold text-gray-900">
 {selectedCard.user ? `${selectedCard.user.firstName} ${selectedCard.user.lastName}` : (selectedCard.recipientEmail || t('Ανώνυμος', 'Anonymous'))}
 </p>
 </div>
 <div className="bg-gray-50 rounded-lg p-4 border border-gray-100">
 <p className="text-xs font-medium text-gray-500 mb-1">{t('Ημερομηνία αγοράς', 'Purchase Date')}</p>
 <p className="text-sm font-bold text-gray-900">
 {new Date(selectedCard.createdAt).toLocaleDateString()}
 </p>
 </div>
 </div>

 <div className="grid grid-cols-2 gap-4">
 <div className="bg-blue-50 rounded-lg p-4 border border-blue-100">
 <p className="text-xs font-medium text-blue-600 mb-1">{t('Αρχική αξία', 'Original Value')}</p>
 <p className="text-lg font-black text-blue-700">€{Number(selectedCard.amount).toFixed(2)}</p>
 </div>
 <div className="bg-green-50 rounded-lg p-4 border border-green-100">
 <p className="text-xs font-medium text-green-600 mb-1">{t('Υπόλοιπο', 'Remaining Balance')}</p>
 <p className="text-lg font-black text-green-700">€{Number(selectedCard.balance).toFixed(2)}</p>
 </div>
 </div>

 {selectedCard.redeemedByUser && (
 <div className="mt-6 border-t border-gray-100 pt-4">
 <h4 className="text-sm font-bold text-gray-900 mb-3">{t('Ιστορικό εξαργύρωσης', 'Redemption History')}</h4>
 <div className="bg-gray-50 rounded-lg p-4 border border-gray-100">
 <p className="text-xs font-medium text-gray-500 mb-1">{t('Χρησιμοποιήθηκε από', 'Used By')}</p>
 <p className="text-sm font-bold text-gray-900 mb-2">
 {selectedCard.redeemedByUser.firstName} {selectedCard.redeemedByUser.lastName}
 </p>
 
 <p className="text-xs font-medium text-gray-500 mb-1">{t('Χρησιμοποιήθηκε στην κλινική', 'Used At Clinic')}</p>
 <p className="text-sm font-bold text-gray-900 mb-2">
 {selectedCard.redeemedAppointment?.clinic?.name || t('Δ/Υ', 'N/A')}
 </p>

 <p className="text-xs font-medium text-gray-500 mb-1">{t('Ημερομηνία εξαργύρωσης', 'Redemption Date')}</p>
 <p className="text-sm font-bold text-gray-900">
 {selectedCard.redeemedAt ? new Date(selectedCard.redeemedAt).toLocaleString() : t('Δ/Υ', 'N/A')}
 </p>
 </div>
 </div>
 )}
 
 {!selectedCard.redeemedByUser && selectedCard.amount !== selectedCard.balance && (
 <div className="mt-6 border-t border-gray-100 pt-4">
 <h4 className="text-sm font-bold text-gray-900 mb-3">{t('Ιστορικό εξαργύρωσης', 'Redemption History')}</h4>
 <p className="text-sm text-gray-500">{t('Αυτή η κάρτα εξαργυρώθηκε εν μέρει χειροκίνητα από διαχειριστή.', 'This card was partially redeemed manually by an administrator.')}</p>
 </div>
 )}
 </div>
 </div>
 </div>
 )}
 </div>
 );
};

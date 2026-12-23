import { AppointmentBalanceBox, AppointmentBalance } from '@/components/crm/AppointmentBalanceBox';
import React from 'react';
import { PaymentMethod, Appointment, AppointmentStatus } from '../../types/clinic.types';
import { X, Euro, CreditCard, Banknote, Building2, Gift, RefreshCw, AlertTriangle, CheckCircle } from 'lucide-react';
import { useAppointmentExecution } from '@/hooks/useAppointmentExecution';
import { useLanguage } from '@/hooks/useLanguage';

interface AppointmentExecutionModalProps {
  appointment: Appointment;
  onClose: () => void;
  onComplete: () => void;
}

const AppointmentExecutionModal: React.FC<AppointmentExecutionModalProps> = ({
  appointment,
  onClose,
  onComplete,
}) => {
  const {
    paymentMethod,
    setPaymentMethod,
    giftCardCodeInput,
    setGiftCardCodeInput,
    appliedGiftCard,
    setAppliedGiftCard,
    isValidatingCard,
    finalAmount,
    setFinalAmount,
    treatmentNotes,
    setTreatmentNotes,
    isSubmitting,
    services,
    selectedServiceIds,
    pointsBalance,
    pointsToRedeem,
    setPointsToRedeem,
    toggleService,
    calculateTotal,
    handleValidateGiftCard,
    handleSubmit,
  } = useAppointmentExecution({
    appointment,
    onClose,
    onComplete,
  });

  const { isGreek } = useLanguage();
  const t = (el: string, en: string) => (isGreek ? el : en);

  const paymentMethods = [
    { value: PaymentMethod.CASH, label: t('Μετρητά', 'Cash'), icon: <Banknote className="w-5 h-5" /> },
    { value: PaymentMethod.POS, label: 'POS', icon: <CreditCard className="w-5 h-5" /> },
    { value: PaymentMethod.CARD, label: t('Κάρτα', 'Card'), icon: <CreditCard className="w-5 h-5" /> },
    { value: PaymentMethod.BANK_TRANSFER, label: t('Τραπεζική μεταφορά', 'Bank Transfer'), icon: <Building2 className="w-5 h-5" /> },
  ];

  const isVenuePayment = String(appointment.paymentMethod || '').toLowerCase() === 'venue';
  const hasActualPayment = Number(appointment.amountPaid) > 0 || Number(appointment.appointmentCompletionReport?.amountPaid) > 0;
  // Online = paid through the online gateway. A card payment taken at the clinic is not online.
  const paidMethod = String(appointment.paymentMethod || '').toLowerCase();
  const isOnline = ['viva_wallet', 'online_deposit'].includes(paidMethod);
  const isOnlineCardPaid = isOnline && Number(appointment.amountPaid || 0) > 0;
  const paidLabel = isOnline
    ? t('Πληρωμή online', 'Paid online')
    : paidMethod === 'cash'
      ? t('Πληρωμή με μετρητά στο ιατρείο', 'Paid in cash at the clinic')
      : paidMethod === 'card' || paidMethod === 'pos'
        ? t('Πληρωμή με κάρτα στο ιατρείο', 'Paid by card at the clinic')
        : paidMethod === 'bank_transfer'
          ? t('Πληρωμή με τραπεζική μεταφορά', 'Paid by bank transfer')
          : t('Πληρωμή στο ιατρείο', 'Paid at the clinic');
  
  // An appointment is only already paid if money was actually paid online or recorded, NOT if it was booked to pay at venue
  // Completion / no-show / payment only from the appointment start time.
 const notStarted = new Date(appointment.startTime).getTime() > Date.now();
 const isAlreadyPaid = !isVenuePayment && (hasActualPayment || isOnlineCardPaid);

 return (
 <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[2000] p-4">
 <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border-t-8 border-green-600">
 {/* Header */}
 <div className="flex items-center justify-between p-6 border-b border-gray-100">
 <div>
 <h2 className="text-2xl font-bold text-gray-900">{t('Εκτέλεση ραντεβού', 'Execute Appointment')}</h2>
 <p className="text-sm text-gray-500">{t('Καταχωρίστε τα στοιχεία της θεραπείας και την πληρωμή', 'Record treatment details and payment')}</p>
 </div>
 <button
 onClick={onClose}
 className="p-2 hover:bg-gray-100 rounded-full transition-colors"
 >
 <X className="w-6 h-6 text-gray-400" />
 </button>
 </div>

 {/* Content */}
 <form onSubmit={handleSubmit} className="p-6 space-y-6">
 {/* Appointment/Service Edit */}
 <div className="bg-gray-50 rounded-xl p-4 border border-gray-200">
 <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">{t('Επιλέξτε τις θεραπείες που πραγματοποιήθηκαν', 'Select Treatments Performed')}</h3>
 <div className="space-y-4">
 <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
 {services.map(s => (
 <button
 key={s.id}
 type="button"
 onClick={() => toggleService(s.id)}
 className={`flex items-center justify-between p-3 border-2 rounded-xl transition-all text-left ${
 selectedServiceIds.includes(s.id)
 ? 'border-green-600 bg-green-50'
 : 'border-white bg-white hover:border-gray-100'
 }`}
 >
 <div className="flex-1">
 <p className={`text-xs font-black uppercase ${selectedServiceIds.includes(s.id) ? 'text-green-900' : 'text-gray-900'}`}>
 {s.treatment?.name || t('Υπηρεσία', 'Service')}
 </p>
 <p className="text-[10px] font-bold text-gray-400">€{s.price}</p>
 </div>
 {selectedServiceIds.includes(s.id) && <CheckCircle className="w-4 h-4 text-green-600 shrink-0" />}
 </button>
 ))}
 </div>
 
 {!isAlreadyPaid && (
 <div className="pt-4 border-t border-gray-200">
 <div className="flex items-center justify-between">
 <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{t('Προσαρμογή βασικής τιμής', 'Base Price Adjustment')}</label>
 <div className="relative w-32">
 <Euro className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400" />
 <input
 type="number"
 value={finalAmount}
 onChange={(e) => setFinalAmount(parseFloat(e.target.value) || 0)}
 className="w-full pl-8 pr-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-green-500 outline-none font-bold text-sm"
 />
 </div>
 </div>
 </div>
 )}
 </div>
 </div>

 {isAlreadyPaid ? (
 <div className="bg-emerald-50 rounded-xl p-6 border border-emerald-200 flex flex-col items-center justify-center text-center space-y-2">
 <CheckCircle className="w-10 h-10 text-emerald-500" />
 <h3 className="text-lg font-black text-emerald-800 uppercase tracking-widest">{t('Η πληρωμή ολοκληρώθηκε', 'Payment Complete')}</h3>
 <p className="text-emerald-600 font-bold">
 {paidLabel}
 </p>
 <p className="text-[10px] text-emerald-500 font-black uppercase tracking-widest pt-2">
 {t('Καταβληθέν ποσό', 'Amount Paid')}: €{Number(appointment.amountPaid || appointment.appointmentCompletionReport?.amountPaid || appointment.totalAmount || 0).toFixed(2)}
 </p>
 </div>
 ) : (
 <>
 {/* Pre-paid Gift Card applied online */}
 {appointment.giftCardAmountRedeemed ? (
 <div className="bg-lime-50 rounded-xl p-4 border border-lime-100 flex items-center justify-between">
 <div className="flex items-center gap-2">
 <Gift className="w-5 h-5 text-lime-600" />
 <div>
 <h3 className="text-sm font-bold text-lime-800 uppercase tracking-wider">{t('Εφαρμόστηκε δωροκάρτα', 'Gift Card Applied')}</h3>
 <p className="text-[10px] text-lime-600 font-bold uppercase tracking-widest mt-1">{t('Εφαρμόστηκε κατά την κράτηση', 'Applied during booking')}</p>
 </div>
 </div>
 <span className="text-lg font-black text-lime-700">-€{Number(appointment.giftCardAmountRedeemed).toFixed(2)}</span>
 </div>
 ) : null}

 {/* Loyalty Rewards */}
 <div className="bg-amber-50 rounded-xl p-4 border border-amber-100">
 <div className="flex items-center justify-between mb-3">
 <div className="flex items-center gap-2">
 <Gift className="w-5 h-5 text-amber-600" />
 <h3 className="text-sm font-bold text-amber-800 uppercase tracking-wider">{t('Πόντοι επιβράβευσης', 'Reward Points')}</h3>
 </div>
 <span className="bg-amber-200 text-amber-900 px-2 py-0.5 rounded text-xs font-bold whitespace-nowrap">
 {pointsBalance} {t('πόντοι διαθέσιμοι', 'pts Available')}
 </span>
 </div>

 <div className="space-y-4">
 <div className="flex items-center gap-4">
 <div className="flex-1">
 <p className="text-xs text-amber-700 mb-2">{t('Εξαργυρώστε πόντους για έκπτωση (€1 = 1 πόντος)', 'Redeem points for a discount (€1 = 1pt)')}</p>
 <input
 type="range"
 min="0"
 max={Math.max(pointsBalance, Math.floor(finalAmount), 1)}
 value={pointsToRedeem}
 onChange={(e) => setPointsToRedeem(parseInt(e.target.value) || 0)}
 className="w-full accent-amber-600 h-2 bg-amber-200 rounded-lg appearance-none cursor-pointer"
 />
 </div>
 <div className="w-32">
 <p className="text-[10px] font-bold text-amber-600 uppercase mb-1">{t('Πόντοι προς χρήση', 'Points to use')}</p>
 <div className="relative">
 <input
 type="number"
 min="0"
 value={pointsToRedeem}
 onChange={(e) => {
 const val = parseInt(e.target.value) || 0;
 setPointsToRedeem(val);
 }}
 className={`w-full px-3 py-2 bg-white border rounded-lg font-bold text-sm outline-none transition-colors ${
 pointsToRedeem > pointsBalance ? 'border-red-500 text-red-600 focus:ring-red-500' : 'border-amber-200 text-amber-900 focus:ring-amber-500'
 }`}
 />
 <div className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-black text-amber-300 uppercase">{t('πόντ.', 'pts')}</div>
 </div>
 </div>
 </div>

 {pointsToRedeem > pointsBalance && (
 <div className="flex items-center gap-2 text-red-600 text-[10px] font-bold uppercase animate-pulse">
 <AlertTriangle size={12} />
 <span>{t(`Ανεπαρκές υπόλοιπο (διαθέσιμοι μόνο ${pointsBalance} πόντοι)`, `Insufficient balance (Only ${pointsBalance} pts available)`)}</span>
 </div>
 )}
 
 <div className="flex items-center justify-between p-3 bg-white/50 rounded-lg border border-amber-100">
 <span className="text-[10px] font-bold text-amber-700 uppercase">{t('Αξία εξαργύρωσης', 'Redemption Impact')}</span>
 <span className="text-sm font-black text-amber-900">-€{pointsToRedeem.toFixed(2)}</span>
 </div>
 </div>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
 {/* Payment Method Selection */}
 <div className="space-y-3">
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">
 {t('Τρόπος πληρωμής', 'Payment Method')}
 </label>
 {calculateTotal() > 0 && (
 <>
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mt-4">
 {t('Τρόπος πληρωμής υπολοίπου', 'Remaining Balance Payment Method')}
 </label>
 <div className="grid grid-cols-2 gap-2">
 {paymentMethods.map((method) => (
 <button
 key={method.value}
 type="button"
 onClick={() => setPaymentMethod(method.value)}
 className={`flex items-center gap-2 p-3 border-2 rounded-xl transition-all ${paymentMethod === method.value
 ? 'border-green-600 bg-green-50 ring-2 ring-green-100'
 : 'border-gray-100 hover:border-gray-200'
 }`}
 >
 <div className={paymentMethod === method.value ? 'text-green-600' : 'text-gray-400'}>
 {method.icon}
 </div>
 <span className={`text-sm font-bold ${paymentMethod === method.value ? 'text-green-900' : 'text-gray-600'}`}>
 {method.label}
 </span>
 </button>
 ))}
 </div>
 </>
 )}
 </div>

 <div className="space-y-4">
 {/* Add New Gift Card Section */}
 <div className="bg-gray-50 rounded-xl p-4 border border-gray-200">
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
 {t('Εφαρμογή δωροκάρτας', 'Apply Gift Card')}
 </label>
 {appliedGiftCard ? (
 <div className="flex items-center justify-between p-3 bg-lime-50 border border-lime-200 rounded-lg">
 <div className="flex items-center gap-2">
 <Gift className="w-4 h-4 text-lime-600" />
 <div>
 <p className="text-xs font-bold text-lime-800">{appliedGiftCard.code}</p>
 <p className="text-[10px] text-lime-600 uppercase font-bold">{t('Υπόλοιπο', 'Balance')}: €{appliedGiftCard.balance.toFixed(2)}</p>
 </div>
 </div>
 <button
 type="button"
 onClick={() => setAppliedGiftCard(null)}
 className="text-[10px] text-red-500 font-bold uppercase hover:underline"
 >
 {t('Αφαίρεση', 'Remove')}
 </button>
 </div>
 ) : (
 <div className="flex gap-2">
 <input
 type="text"
 placeholder={t('Εισαγάγετε κωδικό...', 'Enter code...')}
 value={giftCardCodeInput}
 onChange={(e) => setGiftCardCodeInput(e.target.value.toUpperCase())}
 className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm font-bold outline-none focus:ring-2 focus:ring-green-500 uppercase"
 />
 <button
 type="button"
 onClick={handleValidateGiftCard}
 disabled={isValidatingCard || !giftCardCodeInput.trim()}
 className="px-4 py-2 bg-gray-900 text-white text-xs font-bold uppercase rounded-lg hover:bg-gray-800 disabled:opacity-50"
 >
 {isValidatingCard ? '...' : t('Εφαρμογή', 'Apply')}
 </button>
 </div>
 )}
 </div>

 {/* Live price / paid / balance from the server (the list this modal opened from can be stale) */}
 <AppointmentBalanceBox appointmentId={appointment.id} />

 {/* Total Summary */}
 <div className="bg-[#0f172a] rounded-xl p-5 text-white">
 <div className="flex justify-between items-end mb-1">
 <p className="text-xs font-bold text-slate-400">{t('Επανυπολογισμός συνόλου', 'Sum Recalculated')}</p>
 <RefreshCw className="w-3 h-3 text-slate-500" />
 </div>
 <div className="flex items-baseline gap-2">
 <span className="text-2xl font-bold">{t('Σύνολο προς πληρωμή:', 'Total Due:')}</span>
 <span className="text-3xl font-black text-[#10b981]">
 €{calculateTotal().toFixed(2)}
 </span>
 </div>
 <p className="text-[9px] text-slate-500 font-black uppercase tracking-widest mt-2 text-right">
 {t('(Συμπ. όλων των φόρων & εκπτώσεων)', '(Inc. all taxes & discounts)')}
 </p>
 </div>
 </div>
 </div>
 </>
 )}
 
 {/* Treatment Notes */}
 <div className="space-y-2">
 <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">
 {t('Σημειώσεις θεραπείας & κλινικές σημειώσεις', 'Treatment & Clinical Notes')}
 </label>
 <textarea
 value={treatmentNotes}
 onChange={(e) => setTreatmentNotes(e.target.value)}
 rows={3}
 placeholder={t('Προσθέστε ιατρικές σημειώσεις, οδηγίες παρακολούθησης ή αποκλίσεις από την αρχικά κλεισμένη υπηρεσία...', 'Add any medical notes, follow-up advice, or variations from original booked service...')}
 className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none resize-none bg-gray-50"
 />
 </div>

 {notStarted && (
 <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
 {t('Η ολοκλήρωση, η μη προσέλευση και η πληρωμή είναι δυνατές από την ώρα έναρξης του ραντεβού.', 'Completion, no-show and payment are possible from the appointment start time.')}
 </p>
 )}
 {/* Actions */}
 <div className="flex gap-4 pt-4">
 <button
 type="button"
 onClick={onClose}
 className="flex-1 px-6 py-4 bg-gray-100 text-gray-600 rounded-xl hover:bg-gray-200 transition-all font-bold"
 disabled={isSubmitting}
 >
 {t('Πίσω', 'Back')}
 </button>
 <button
 type="button"
 onClick={(e) => handleSubmit(e, AppointmentStatus.NO_SHOW)}
 className="px-6 py-4 bg-red-50 text-red-600 rounded-xl hover:bg-red-100 transition-all font-bold flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
 disabled={isSubmitting || notStarted}
 >
 <AlertTriangle size={16} /> {t('Μη προσέλευση', 'No Show')}
 </button>
 <button
 type="submit"
 className="flex-1 px-6 py-4 bg-green-600 text-white rounded-xl hover:bg-green-700 transition-all font-bold shadow-lg shadow-green-200 flex items-center justify-center gap-2 group disabled:opacity-40 disabled:cursor-not-allowed"
 disabled={isSubmitting || notStarted}
 >
 {isSubmitting ? t('Ολοκλήρωση...', 'Finalizing...') : (
 <>
 {isAlreadyPaid ? t('Ολοκλήρωση ραντεβού', 'Complete Appointment') : t('Ολοκλήρωση & πληρωμή', 'Complete & Pay')}
 <RefreshCw className={`w-5 h-5 ${isSubmitting ? 'animate-spin' : 'group-hover:rotate-180 transition-transform duration-500'}`} />
 </>
 )}
 </button>
 </div>
 </form>
 </div>
 </div>
 );
};

export default AppointmentExecutionModal;

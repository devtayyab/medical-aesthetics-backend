import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { css } from "@emotion/css";
import { User, ChevronRight, ChevronLeft, CreditCard, Building2, Receipt, Search, ArrowRight, Wallet, History, Gift, X, Sparkles } from "lucide-react";
import { paymentsAPI, bookingAPI } from "@/services/api";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";

// Use the ultra-premium elite aesthetic hero image
import HeroBg from "@/assets/Payments_Hero.png";
import { formatDate } from "@/utils/formatters";
import { PageHeroBanner } from "@/components/molecules/PageHeroBanner";

const sectionStyles = css`
  min-height: 100vh;
  background: #F8FAFC;
`;

const glassCard = css`
  background: #ffffff;
  border-radius: 28px;
  box-shadow: 0 30px 60px -15px rgba(0, 0, 0, 0.05), 0 1px 3px rgba(0, 0, 0, 0.02);
  border: 1px solid #E5E7EB;
  width: 100%;
  max-width: 1100px;
  margin: 0 auto 50px;
  position: relative;
  z-index: 20;
  overflow: hidden;
  transition: border-color 0.3s ease, box-shadow 0.3s ease;

  @media (min-width: 640px) {
    border-radius: 36px;
  }

  &:hover {
    border-color: rgba(203, 255, 56, 0.6);
    box-shadow: 0 35px 70px -15px rgba(203, 255, 56, 0.12);
  }
`;

export const Payments: React.FC = () => {
  const [isGreek, setIsGreek] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem('preferredLang') === 'el'
  );

  useEffect(() => {
    const handleLang = () => {
      setIsGreek(localStorage.getItem('preferredLang') === 'el');
    };
    window.addEventListener('storage', handleLang);
    window.addEventListener('languagechange', handleLang);
    return () => {
      window.removeEventListener('storage', handleLang);
      window.removeEventListener('languagechange', handleLang);
    };
  }, []);

  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const fetchUnifiedFinancials = async () => {
    try {
      // Fetch both transactions and appointments
      const [walletRes, appointmentsRes] = await Promise.all([
        paymentsAPI.getMyWallet({ limit: 100 }),
        bookingAPI.getUserAppointments()
      ]);

      const transactions = walletRes.data.items || [];
      const allAppointments = appointmentsRes.data || [];

      // Get all completed/executed appointments
      // The customer sees the date of the VISIT, not the day the payment was typed in.
      const aptStartById = new Map<string, string>(
        allAppointments.filter((a: any) => a?.id && a.startTime).map((a: any) => [a.id, a.startTime]),
      );
      const completedApts = allAppointments.filter((a: any) =>
        ['completed', 'executed'].includes(a.status?.toLowerCase())
      );

      // Merge logic: Start with transactions, then add completed appointments 
      // that don't have a transaction associated with them yet.
      // One row per appointment with its FINAL amount: every payment/deposit of the visit minus
      // refunds. Partial payments, corrections and reversals are not listed one by one.
      const unifiedList: any[] = [];
      const byAppointment = new Map<string, any[]>();
      transactions.forEach((t: any) => {
        const aptId = t.appointmentId || t.appointment?.id;
        if (!aptId) { unifiedList.push(t); return; }
        if (!byAppointment.has(aptId)) byAppointment.set(aptId, []);
        byAppointment.get(aptId)!.push(t);
      });
      byAppointment.forEach((rows, aptId) => {
        const status = (r: any) => String(r.status || '').toLowerCase();
        const kind = (r: any) => String(r.type || '').toLowerCase();
        const paidRows = rows.filter(r => (kind(r) === 'payment' || kind(r) === 'deposit') && ['completed', 'refunded'].includes(status(r)));
        const refundRows = rows.filter(r => kind(r) === 'refund' && status(r) !== 'failed' && status(r) !== 'voided');
        const paid = paidRows.reduce((s, r) => s + Number(r.amount || 0), 0);
        const refunded = refundRows.reduce((s, r) => s + Math.abs(Number(r.amount || 0)), 0);
        const net = Math.round((paid - refunded) * 100) / 100;
        if (paidRows.length === 0) return; // nothing was really paid for this visit
        const latest = [...rows].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
        const main = paidRows[paidRows.length - 1] || latest;
        unifiedList.push({
          ...main,
          id: `apt-${aptId}`,
          appointmentId: aptId,
          amount: Math.max(0, net),
          type: 'payment',
          status: net <= 0 ? 'refunded' : 'completed',
          createdAt: latest.createdAt,
          displayDate: main.appointment?.startTime || aptStartById.get(aptId) || latest.createdAt,
        });
      });

      completedApts.forEach((apt: any) => {
        const hasTransaction = transactions.some((t: any) => t.appointmentId === apt.id);
        // Only money that was really paid: a completed visit with nothing paid (or whose
        // payment was reversed) is not a payment.
        const paidAmount = Number(apt.amountPaid || 0);
        if (!hasTransaction && paidAmount > 0) {
          unifiedList.push({
            id: `apt-${apt.id}`,
            amount: paidAmount,
            status: 'completed',
            type: 'payment',
            createdAt: apt.completedAt || apt.updatedAt || apt.startTime,
            displayDate: apt.startTime,
            method: apt.paymentMethod || 'manual',
            appointment: apt,
            clinic: apt.clinic
          });
        }
      });

      // Sort by newest first
      const shownDate = (p: any) => new Date(p.displayDate || p.createdAt).getTime();
      unifiedList.sort((a, b) => shownDate(b) - shownDate(a));

      setPayments(unifiedList);
    } catch (error) {
      console.error("Error fetching unified financial ledger:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUnifiedFinancials();
  }, []);

  // Display labels only; the status values themselves come from the API unchanged.
  const statusLabelsEl: Record<string, string> = {
    completed: "Ολοκληρώθηκε",
    pending: "Σε εκκρεμότητα",
    failed: "Απέτυχε",
    refunded: "Επιστροφή χρημάτων",
    cancelled: "Ακυρώθηκε",
  };

  const totalPages = Math.ceil(payments.length / itemsPerPage);
  const paginatedPayments = payments.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const totalSpend = payments.reduce((acc, curr) => {
    if (curr.type === 'refund') return acc - Number(curr.amount);
    return acc + Number(curr.amount);
  }, 0);

  return (
    <div className={`${sectionStyles} relative overflow-x-hidden`}>
      <PageHeroBanner image={HeroBg} imagePosition="center 38%" maxWidthClass="max-w-[1300px]">
        <div className="max-w-xl">
          <motion.div 
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white border border-gray-200 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.2em] shadow-sm mb-4 sm:mb-6"
          >
            <Link to="/my-account" className="text-gray-900 border-b border-gray-900/30 hover:border-black pb-0.5">
              {isGreek ? "ΛΟΓΑΡΙΑΣΜΟΣ" : "ACCOUNT"}
            </Link>
            <ChevronRight size={12} className="text-[#84cc16]" />
            <span className="text-[#84cc16] font-extrabold">
              {isGreek ? "ΧΡΕΩΣΕΙΣ ΚΑΙ ΟΙΚΟΝΟΜΙΚΑ" : "CHARGES & FINANCIALS"}
            </span>
          </motion.div>

          <motion.h1 
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-3xl sm:text-5xl md:text-6xl font-black uppercase tracking-tight leading-none text-gray-900 drop-shadow-sm"
          >
            {isGreek ? "ΠΛΗΡΩΜΕΣ & ΧΡΕΩΣΕΙΣ" : <>PAYMENTS & <span className="text-[#84cc16] sm:text-[#a3e635]">INVOICES</span></>}
          </motion.h1>

          <motion.p 
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
            className="text-gray-600 mt-3 sm:mt-5 font-bold text-xs sm:text-base max-w-lg leading-relaxed"
          >
            {isGreek 
              ? "Το πλήρες ιστορικό πληρωμών σας σε συνεργαζόμενες κλινικές και θεραπείες." 
              : "Your complete financial history across all clinics and treatments. Track every deposit and transaction."}
          </motion.p>
        </div>
      </PageHeroBanner>

      <div className="relative z-10 max-w-[1300px] w-full mx-auto px-4 sm:px-8 pt-8 sm:pt-10 pb-24">
        {/* Summary Quick Stats - solid cards below the banner */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="flex flex-wrap gap-4 mb-6 sm:mb-8"
        >
          <div className="bg-white px-6 py-4 rounded-2xl border border-gray-200 shadow-lg shadow-black/5 transition-all">
            <p className="text-[10px] font-black text-gray-600 uppercase tracking-widest mb-1">
              {isGreek ? "Συνολικό Ποσό" : "Total Spent"}
            </p>
            <p className="text-2xl font-black text-gray-900 tabular-nums">€{totalSpend.toFixed(2)}</p>
          </div>
          <div className="bg-white px-6 py-4 rounded-2xl border border-gray-200 shadow-lg shadow-black/5 transition-all">
            <p className="text-[10px] font-black text-gray-600 uppercase tracking-widest mb-1">
              {isGreek ? "Συναλλαγές" : "Transactions"}
            </p>
            <p className="text-2xl font-black text-gray-900 tabular-nums">{payments.length}</p>
          </div>
        </motion.div>

        {/* Payments Table Card */}
        <motion.div
          initial={{ opacity: 0, y: 25 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className={glassCard}
        >
          <div className="p-6 sm:p-10 border-b border-gray-200/60 flex flex-col md:flex-row md:items-center justify-between gap-6 bg-white">
            <div className="flex items-center gap-4 sm:gap-6">
              <div className="size-12 sm:size-16 shrink-0 rounded-[20px] bg-black text-[#CBFF38] flex items-center justify-center shadow-xl shadow-black/10">
                <History size={24} />
              </div>
              <div>
                <h3 className="text-xl sm:text-2xl font-black uppercase text-gray-900 tracking-tight">
                  {isGreek ? "Ιστορικό πληρωμών" : "Payment History"}
                </h3>
                <p className="text-[11px] text-gray-500 font-medium mt-1.5 leading-relaxed max-w-xl">
                  {isGreek 
                    ? "* Οι πληρωμές που εμφανίζονται εδώ αφορούν συναλλαγές με τις αντίστοιχες κλινικές ή ιατρούς. Το BeautyDoctors παρέχει την πλατφόρμα και δεν ενεργεί ως αποδέκτης των πληρωμών αυτών." 
                    : "* Payments shown here are transactions with the respective clinics or medical professionals. Beauty Doctors provides the platform and does not act as the recipient of these payments."}
                </p>
                <p className="text-[10px] font-black text-gray-600 uppercase tracking-[0.2em] mt-2">
                  {isGreek ? "Ιστορικό & Επαλήθευση" : "Transaction History & Verification"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <Receipt className="text-gray-500 hidden sm:block" size={40} />
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center py-32 gap-6">
              <div className="size-12 border-4 border-[#CBFF38] border-t-transparent rounded-full animate-spin" />
              <p className="text-gray-600 font-black text-[11px] uppercase tracking-[0.2em]">{isGreek ? "Φόρτωση συναλλαγών..." : "Syncing global ledger..."}</p>
            </div>
          ) : payments.length > 0 ? (
            <>
              <div className="divide-y divide-gray-200/50">
                {paginatedPayments.map((payment, i) => (
                  <motion.div
                    key={payment.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className="flex flex-col sm:flex-row items-start sm:items-center justify-between px-6 sm:px-10 py-6 sm:py-8 gap-4 sm:gap-0 hover:bg-gray-50 transition-all group"
                  >
                    <div className="flex items-center gap-4 sm:gap-8">
                      <div className={`size-12 sm:size-14 rounded-2xl flex items-center justify-center text-xl transition-transform group-hover:scale-105 duration-300 ${payment.type === 'refund' ? 'bg-orange-500/15 text-orange-600' : 'bg-black text-[#CBFF38]'}`}>
                        {payment.method === "gift_card" ? <Gift size={22} /> : payment.method === "cash" ? <Wallet size={22} /> : <CreditCard size={22} />}
                      </div>
                      <div>
                        <p className="font-black text-base sm:text-xl text-gray-900 tracking-tight leading-none uppercase">
                          {payment.appointment?.service?.treatment?.name || payment.notes || (isGreek ? "Πληρωμή θεραπείας" : "Treatment Payment")}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3">
                          <span className="flex items-center gap-1.5 text-[10px] text-gray-500 font-extrabold uppercase tracking-widest">
                            <Building2 size={12} className="text-[#84cc16]" /> {payment.clinic?.name || (isGreek ? "Κλινική" : "Clinic")}
                          </span>
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-300" />
                          <span className="text-[10px] text-gray-600 font-extrabold uppercase tracking-widest">
                            {formatDate(payment.displayDate || payment.createdAt)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right self-end sm:self-auto">
                      <p className={`font-black text-2xl tabular-nums tracking-tight ${payment.type === 'refund' ? 'text-orange-500' : 'text-gray-900'}`}>
                        {payment.type === 'refund' ? '-' : ''}€{Number(payment.amount).toFixed(2)}
                      </p>
                      <span className={`inline-block mt-2 px-3 py-1 rounded-full uppercase font-black text-[9px] tracking-widest border ${payment.status === 'completed'
                        ? 'bg-emerald-500/15 text-emerald-800 border-emerald-500/30'
                        : 'bg-orange-500/15 text-orange-800 border-orange-500/30'
                        }`}>
                        {isGreek ? (statusLabelsEl[String(payment.status || "").toLowerCase()] || payment.status) : payment.status}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>

              {totalPages > 1 && (
                <div className="px-6 sm:px-10 py-5 bg-white border-t border-gray-200/50 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <p className="text-[11px] font-black uppercase tracking-widest text-gray-500">
                    {isGreek ? `Εμφάνιση ${(currentPage - 1) * itemsPerPage + 1} - ${Math.min(currentPage * itemsPerPage, payments.length)} από ${payments.length}` : `Showing ${(currentPage - 1) * itemsPerPage + 1} - ${Math.min(currentPage * itemsPerPage, payments.length)} of ${payments.length} transactions`}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="size-9 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-gray-700 hover:bg-black hover:text-[#CBFF38] hover:border-black disabled:opacity-30 disabled:cursor-not-allowed transition-all shadow-sm"
                      title={isGreek ? "Προηγούμενη σελίδα" : "Previous page"}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <div className="flex items-center gap-1.5">
                      {Array.from({ length: totalPages }, (_, idx) => idx + 1).map(pageNum => {
                        const isActive = pageNum === currentPage;
                        return (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setCurrentPage(pageNum)}
                            className={`size-9 rounded-xl text-xs font-black transition-all ${isActive ? 'bg-black text-[#CBFF38] shadow-md shadow-black/10' : 'bg-white border border-gray-200 text-gray-700 hover:border-black hover:text-black'}`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="size-9 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-gray-700 hover:bg-black hover:text-[#CBFF38] hover:border-black disabled:opacity-30 disabled:cursor-not-allowed transition-all shadow-sm"
                      title={isGreek ? "Επόμενη σελίδα" : "Next page"}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="py-24 text-center px-4">
              <div className="size-16 rounded-full bg-white border border-gray-200 flex items-center justify-center mx-auto mb-4 text-gray-600">
                <Receipt size={24} />
              </div>
              <h4 className="text-lg font-black uppercase text-gray-900 mb-2">{isGreek ? "Δεν βρέθηκαν συναλλαγές" : "No Transactions Found"}</h4>
              <p className="text-gray-500 text-xs font-medium max-w-sm mx-auto">
                {isGreek
                  ? "Δεν υπάρχουν ακόμη συναλλαγές. Τα επιβεβαιωμένα ραντεβού και οι πληρωμές σας θα εμφανίζονται αυτόματα εδώ."
                  : "Your payment ledger is currently clean. Confirmed appointments and payments will automatically populate here."}
              </p>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
};

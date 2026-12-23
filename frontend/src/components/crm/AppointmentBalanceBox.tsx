import React, { useEffect, useRef, useState } from 'react';
import { bookingAPI } from '@/services/api';
import { useLanguage } from '@/hooks/useLanguage';

export interface AppointmentBalance {
  total: number;
  paid: number;
  balance: number;
}

interface Props {
  appointmentId?: string | null;
  /** Called with the live figures from the server, so the form can ask only for the balance. */
  onLoaded?: (summary: AppointmentBalance) => void;
  className?: string;
}

/**
 * Price - already paid - balance of an appointment, read from the server every time a
 * completion / payment form opens. The appointment object a screen holds can be stale
 * (another user took a payment meanwhile), so forms never rely on it for money.
 */
export const AppointmentBalanceBox: React.FC<Props> = ({ appointmentId, onLoaded, className }) => {
  const { isGreek } = useLanguage();
  const [summary, setSummary] = useState<AppointmentBalance | null>(null);
  const [failed, setFailed] = useState(false);
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  useEffect(() => {
    let cancelled = false;
    setSummary(null);
    setFailed(false);
    if (!appointmentId) return;
    bookingAPI
      .getPaymentSummary(appointmentId)
      .then((res: any) => {
        if (cancelled) return;
        const data = res?.data ?? res ?? {};
        const next: AppointmentBalance = {
          total: Number(data.total || 0),
          paid: Math.round((Number(data.paid || 0) + Number(data.giftCardRedeemed || 0)) * 100) / 100,
          balance: Number(data.balance || 0),
        };
        setSummary(next);
        onLoadedRef.current?.(next);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [appointmentId]);

  if (!appointmentId) return null;
  if (failed) {
    return (
      <div className={`rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800 ${className || ''}`}>
        {isGreek
          ? 'Δεν ήταν δυνατή η φόρτωση των πληρωμών. Ελέγξτε το ραντεβού στο ημερολόγιο πριν καταχωρίσετε ποσό.'
          : 'Payments could not be loaded. Check the appointment in the calendar before entering an amount.'}
      </div>
    );
  }
  if (!summary) {
    return (
      <div className={`rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-bold text-slate-400 ${className || ''}`}>
        {isGreek ? 'Φόρτωση πληρωμών...' : 'Loading payments...'}
      </div>
    );
  }

  const cell = (label: string, value: number, tone: string) => (
    <div>
      <div className={`text-[10px] font-bold uppercase ${tone}`}>{label}</div>
      <div className="font-black text-slate-900">€{value.toFixed(2)}</div>
    </div>
  );

  return (
    <div className={className || ''}>
      <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
        {cell(isGreek ? 'Τιμή' : 'Price', summary.total, 'text-slate-400')}
        {cell(isGreek ? 'Πληρώθηκαν' : 'Paid', summary.paid, 'text-emerald-600')}
        {cell(isGreek ? 'Υπόλοιπο' : 'Balance', summary.balance, 'text-amber-600')}
      </div>
      {summary.paid > 0 && (
        <p className="mt-2 text-[11px] font-bold text-amber-700">
          {isGreek
            ? `Έχουν ήδη πληρωθεί €${summary.paid.toFixed(2)}. Καταχωρίστε μόνο το ποσό που εισπράττετε τώρα.`
            : `€${summary.paid.toFixed(2)} has already been paid. Enter only the amount you receive now.`}
        </p>
      )}
    </div>
  );
};

export default AppointmentBalanceBox;

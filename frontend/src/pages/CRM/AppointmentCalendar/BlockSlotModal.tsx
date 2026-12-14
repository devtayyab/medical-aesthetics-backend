import React, { useState, useEffect } from 'react';
import { X, Lock, Clock, Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { adminAPI } from '@/services/api';
import { BLOCK_REASON_OPTIONS, TIME_OPTIONS } from './constants';
import { useLanguage } from '@/hooks/useLanguage';
import { createClinicUTCDateTime } from './useCalendarData';
import type { BlockSlotFormData } from './types';

interface BlockSlotModalProps {
  isOpen: boolean;
  initialDate?: string;
  initialTime?: string;
  /** Clinic currently viewed in the calendar; the modal opens on it. */
  initialClinicId?: string;
  clinics: any[];
  salespersons: any[];
  onClose: () => void;
  onSuccess: () => void;
}

export const BlockSlotModal: React.FC<BlockSlotModalProps> = ({
  isOpen,
  initialDate,
  initialTime,
  initialClinicId,
  clinics,
  salespersons: _salespersons,
  onClose,
  onSuccess,
}) => {
  const { isGreek } = useLanguage();
  const t = (el: string, en: string) => (isGreek ? el : en);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState<BlockSlotFormData>({
    clinicId: '',
    salesPersonId: '',
    date: initialDate || format(new Date(), 'yyyy-MM-dd'),
    startTime: initialTime || '10:00',
    endTime: '11:00',
    reason: 'MEETING',
    customReason: '',
    wholeClinic: false,
  });

  useEffect(() => {
    if (isOpen) {
      setForm(prev => ({
        ...prev,
        // Always the clinic being viewed; never a stale/first clinic when one is selected.
        // With "All Clinics" selected there is no clinic to assume: the user must choose one.
        // (It used to fall back to the first clinic in the list, so the block was saved in a
        // clinic nobody was looking at.)
        clinicId: initialClinicId && initialClinicId !== 'all' ? initialClinicId : (clinics.length === 1 ? clinics[0].id : ''),
        date: initialDate || format(new Date(), 'yyyy-MM-dd'),
        startTime: initialTime || '10:00',
        wholeClinic: false,
      }));
    }
  }, [isOpen, initialDate, initialTime, initialClinicId, clinics]);

  const handleSubmit = async () => {
    if (!form.clinicId) { toast.error(t('Παρακαλούμε επιλέξτε κλινική.', 'Please select a clinic.')); return; }
    if (!form.date || !form.startTime || !form.endTime) { toast.error(t('Παρακαλούμε συμπληρώστε όλα τα πεδία ώρας.', 'Please fill in all time fields.')); return; }

    const startMs = new Date(`${form.date}T${form.startTime}`).getTime();
    const endMs = new Date(`${form.date}T${form.endTime}`).getTime();
    if (endMs <= startMs) { toast.error(t('Η ώρα λήξης πρέπει να είναι μετά την ώρα έναρξης.', 'End time must be after start time.')); return; }

    const baseReason = form.reason.replace('_', ' ');
    const reasonText = form.reason === 'OTHER'
      ? form.customReason || 'Other'
      : form.customReason ? `${baseReason} - ${form.customReason}` : baseReason;

    const clinic = clinics.find(c => c.id === form.clinicId);
    const tz = clinic?.timezone || 'Europe/Athens';
    const localDate = new Date(`${form.date}T12:00:00`);
    
    const startDateTime = createClinicUTCDateTime(localDate, form.startTime, tz);
    const endDateTime = createClinicUTCDateTime(localDate, form.endTime, tz);

    setIsSubmitting(true);
    try {
      await adminAPI.blockSlot({
        clinicId: form.clinicId,
        // Clinic-wide block; the server records who blocked it (blockedById).
        providerId: null,
        // false: the block takes ONE treatment room (like an appointment); true: whole clinic.
        wholeClinic: form.wholeClinic === true,
        startTime: startDateTime.toISOString(),
        endTime: endDateTime.toISOString(),
        reason: reasonText,
      });
      toast.success(t('Η ώρα αποκλείστηκε με επιτυχία!', 'Time slot blocked successfully!'));
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('Ο αποκλεισμός της ώρας απέτυχε.', 'Failed to block time slot.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  // Reason as shown in the preview (the text saved with the block is unchanged).
  const previewReason = isGreek
    ? BLOCK_REASON_OPTIONS.find(o => o.value === form.reason)?.labelEl || form.reason.replace('_', ' ')
    : form.reason.replace('_', ' ');

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-slate-800 to-slate-900 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-white/10 rounded-lg flex items-center justify-center">
              <Lock className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-black text-white">{t('Αποκλεισμός ώρας', 'Block Time Slot')}</h2>
              <p className="text-[10px] text-slate-400">{t('Ορίστε ένα χρονικό διάστημα ως μη διαθέσιμο', 'Mark a time slot as unavailable')}</p>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4 overflow-y-auto flex-1">
          {/* Clinic */}
          <div>
            <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">{t('Κλινική', 'Clinic')}</label>
            <select
              value={form.clinicId}
              onChange={e => setForm(prev => ({ ...prev, clinicId: e.target.value }))}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400"
            >
              <option value="">{t('Επιλέξτε κλινική...', 'Select clinic...')}</option>
              {[...clinics].sort((a, b) => (a.name || '').localeCompare(b.name || '', ['el', 'en'], { sensitivity: 'base' })).map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          {/* Date */}
          <div>
            <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">{t('Ημερομηνία', 'Date')}</label>
            <input
              type="date"
              value={form.date}
              onChange={e => setForm(prev => ({ ...prev, date: e.target.value }))}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400"
            />
          </div>

          {/* Time Range */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                <Clock className="inline w-3 h-3 mr-1" /> {t('Ώρα έναρξης', 'Start Time')}
              </label>
              <select
                value={form.startTime}
                onChange={e => setForm(prev => ({ ...prev, startTime: e.target.value }))}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400"
              >
                {TIME_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-1.5">
                <Clock className="inline w-3 h-3 mr-1" /> {t('Ώρα λήξης', 'End Time')}
              </label>
              <select
                value={form.endTime}
                onChange={e => setForm(prev => ({ ...prev, endTime: e.target.value }))}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400"
              >
                {TIME_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Reason */}
          <div>
            <label className="block text-[11px] font-black text-slate-600 uppercase tracking-wide mb-2">{t('Αιτία', 'Reason')}</label>
            <div className="grid grid-cols-2 gap-2">
              {BLOCK_REASON_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => setForm(prev => ({ ...prev, reason: opt.value as any }))}
                  className={`py-2.5 px-3 rounded-xl border text-[11px] font-bold transition-all ${
                    form.reason === opt.value
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-300'
                  }`}
                >
                  {isGreek ? opt.labelEl : opt.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={form.customReason}
              onChange={e => setForm(prev => ({ ...prev, customReason: e.target.value }))}
              placeholder={t('Πρόσθετες λεπτομέρειες (προαιρετικά)...', 'Additional details (optional)...')}
              className="mt-3 w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400"
            />
          </div>

          {/* One room (default) or the whole clinic */}
          <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer">
            <input
              type="checkbox"
              checked={form.wholeClinic === true}
              onChange={e => setForm(prev => ({ ...prev, wholeClinic: e.target.checked }))}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-400"
            />
            <span className="min-w-0">
              <span className="block text-[12px] font-bold text-slate-800">
                {t('Αποκλεισμός ολόκληρου του ιατρείου', 'Block the entire clinic')}
              </span>
              <span className="block text-[11px] text-slate-500 leading-snug">
                {form.wholeClinic
                  ? t('Καμία αίθουσα δεν θα είναι διαθέσιμη αυτή την ώρα (π.χ. αργία).', 'No treatment room will be available at this time (e.g. public holiday).')
                  : t('Χωρίς αυτή την επιλογή δεσμεύεται ΜΙΑ αίθουσα, όπως ένα ραντεβού.', 'Without this option ONE treatment room is taken, like an appointment.')}
              </span>
            </span>
          </label>

          {/* Preview */}
          <div className="flex items-start gap-2 p-3 bg-orange-50 border border-orange-200 rounded-xl">
            <Lock className="w-4 h-4 text-orange-500 flex-shrink-0 mt-0.5" />
            <div className="text-[11px] text-orange-700 font-medium">
              {isGreek ? (
                <p>
                  Αποκλεισμός της <strong>{form.date}</strong> από <strong>{form.startTime}</strong> έως <strong>{form.endTime}</strong>.
                  Δεν θα είναι δυνατή η κράτηση νέων ραντεβού σε αυτό το διάστημα.
                </p>
              ) : (
              <p>
                Blocking <strong>{form.date}</strong> from <strong>{form.startTime}</strong> to <strong>{form.endTime}</strong>.
                New appointments cannot be booked during this period.
              </p>
              )}
              <p className="mt-1 font-bold">
                {t('Αιτία', 'Reason')}: {form.reason === 'OTHER' 
                  ? form.customReason || '—' 
                  : form.customReason 
                    ? `${previewReason} - ${form.customReason}`
                    : previewReason}
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-100 bg-slate-50 shrink-0">
          <button onClick={onClose} className="px-4 py-2.5 text-[12px] font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors">
            {t('Ακύρωση', 'Cancel')}
          </button>
          <button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="px-5 py-2.5 text-[12px] font-black bg-slate-900 text-white rounded-xl hover:bg-slate-800 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {t('Αποκλεισμός ώρας', 'Block Slot')}
          </button>
        </div>
      </div>
    </div>
  );
};

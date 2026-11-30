import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Send, RefreshCcw } from 'lucide-react';
import { adminAPI } from '@/services/api';
import { confirmDialog } from '@/components/molecules/ConfirmDialog';
import { useLanguage } from '@/hooks/useLanguage';

interface PendingAccount {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  invitationSentAt: string | null;
  appointmentCount: number;
  lastAppointmentAt: string | null;
  fromFresha: boolean;
  blockedReason: string | null;
}

type Mode = 'off' | 'test' | 'on';

const MAX_PER_SEND = 50;

const REASONS: Record<string, { en: string; el: string }> = {
  no_valid_email: { en: 'No valid email', el: 'Δεν υπάρχει έγκυρο email' },
  email_bounced: { en: 'Email bounced', el: 'Το email επιστράφηκε ως ανεπίδοτο' },
  notifications_disabled: { en: 'Notifications disabled', el: 'Απενεργοποιημένες ειδοποιήσεις' },
  already_sent: { en: 'Already sent', el: 'Έχει ήδη σταλεί' },
  just_sent: { en: 'Sent a moment ago', el: 'Εστάλη πριν από λίγο' },
  password_already_set: { en: 'Password already set', el: 'Ο κωδικός έχει ήδη οριστεί' },
  not_an_active_customer: { en: 'Not an active customer', el: 'Μη ενεργός πελάτης' },
  send_failed: { en: 'Email could not be sent', el: 'Δεν ήταν δυνατή η αποστολή του email' },
  not_found: { en: 'Customer not found', el: 'Ο πελάτης δεν βρέθηκε' },
};

const MODES: Array<{ value: Mode; label: string; labelEl: string; hint: string; hintEl: string }> = [
  {
    value: 'off',
    label: 'Off',
    labelEl: 'Ανενεργές',
    hint: 'Nothing is sent automatically.',
    hintEl: 'Δεν αποστέλλεται τίποτα αυτόματα.',
  },
  {
    value: 'test',
    label: 'Test',
    labelEl: 'Δοκιμή',
    hint: 'Only to the test addresses below.',
    hintEl: 'Μόνο στις δοκιμαστικές διευθύνσεις παρακάτω.',
  },
  {
    value: 'on',
    label: 'On',
    labelEl: 'Ενεργές',
    hint: 'Every customer who has not set a password.',
    hintEl: 'Σε κάθε πελάτη που δεν έχει ορίσει κωδικό.',
  },
];

const fmt = (value: string | null) => (value ? new Date(value).toLocaleDateString('el-GR') : '-');
const fullName = (r: PendingAccount) => `${r.firstName || ''} ${r.lastName || ''}`.trim();
const errorText = (err: any, fallback: string) => err?.response?.data?.message || fallback;

export const AccountInvitations: React.FC = () => {
  const { isGreek } = useLanguage();
  const t = (el: string, en: string) => (isGreek ? el : en);
  // Lets the load callbacks read the current language without re-running on a language switch.
  const isGreekRef = useRef(isGreek);
  isGreekRef.current = isGreek;
  const reasonText = (reason: string) => {
    const entry = REASONS[reason];
    return entry ? (isGreek ? entry.el : entry.en) : reason;
  };

  const [rows, setRows] = useState<PendingAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [freshaOnly, setFreshaOnly] = useState(true);
  const [show, setShow] = useState<'unsent' | 'sent' | 'all'>('unsent');
  const [savedMode, setSavedMode] = useState<Mode | null>(null);
  const [mode, setMode] = useState<Mode>('off');
  const [testEmails, setTestEmails] = useState('');

  const loadRows = useCallback(async () => {
    setIsLoading(true);
    try {
      setRows((await adminAPI.getPendingAccounts()).data || []);
    } catch (err) {
      toast.error(
        errorText(err, isGreekRef.current ? 'Αποτυχία φόρτωσης των πελατών' : 'Failed to load the customers'),
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRows();
    adminAPI
      .getInvitationSettings()
      .then((res: any) => {
        setMode(res.data.mode);
        setSavedMode(res.data.mode);
        setTestEmails((res.data.testEmails || []).join('\n'));
      })
      .catch((err: any) =>
        toast.error(
          errorText(err, isGreekRef.current ? 'Αποτυχία φόρτωσης των ρυθμίσεων' : 'Failed to load the settings'),
        ),
      );
  }, [loadRows]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(r => {
      if (freshaOnly && !r.fromFresha) return false;
      if (show === 'unsent' && r.invitationSentAt) return false;
      if (show === 'sent' && !r.invitationSentAt) return false;
      return !q || `${fullName(r)} ${r.email || ''} ${r.phone || ''}`.toLowerCase().includes(q);
    });
  }, [rows, search, freshaOnly, show]);

  // Customers ticked while searching stay selected; they are all named before sending.
  const chosen = rows.filter(r => selected.has(r.id) && !r.blockedReason);

  const toggle = (id: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleSend = async () => {
    if (chosen.length === 0 || chosen.length > MAX_PER_SEND) return;
    const again = chosen.filter(r => r.invitationSentAt).length;
    const names = chosen.map(r => fullName(r) || r.email).join(', ');
    const ok = await confirmDialog({
      message: isGreek
        ? `Να σταλεί το email πρόσκλησης σε ${chosen.length} ${chosen.length === 1 ? 'πελάτη' : 'πελάτες'};${
            again ? ` ${again} από αυτούς έχουν ήδη λάβει πρόσκληση.` : ''
          }\n\n${names}`
        : `Send the invitation email to ${chosen.length} customer(s)?${
            again ? ` ${again} of them already received one.` : ''
          }\n\n${names}`,
    });
    if (!ok) return;
    setIsSending(true);
    try {
      const { data } = await adminAPI.sendAccountInvitations(chosen.map(r => r.id), again > 0);
      const failed = (data.results || []).filter((r: any) => !r.sent);
      if (data.sent > 0) {
        toast.success(
          isGreek
            ? data.sent === 1
              ? 'Εστάλη 1 πρόσκληση'
              : `Εστάλησαν ${data.sent} προσκλήσεις`
            : `${data.sent} invitation(s) sent`,
        );
      }
      if (failed.length > 0) {
        const reasons = [...new Set(failed.map((f: any) => reasonText(f.reason)))].join(', ');
        toast.error(
          isGreek
            ? `${failed.length} ${failed.length === 1 ? 'δεν εστάλη' : 'δεν εστάλησαν'}: ${reasons}`
            : `${failed.length} not sent: ${reasons}`,
        );
      }
      setSelected(new Set());
    } catch (err) {
      toast.error(errorText(err, t('Η αποστολή απέτυχε', 'Failed to send')));
    } finally {
      setIsSending(false);
      loadRows();
    }
  };

  const handleSaveMode = async () => {
    if (mode === 'on' && savedMode !== 'on') {
      const ok = await confirmDialog({
        message: t(
          'Να ενεργοποιηθούν οι αυτόματες προσκλήσεις για κάθε πελάτη χωρίς κωδικό;',
          'Switch automatic invitations ON for every customer without a password?',
        ),
        danger: true,
      });
      if (!ok) return;
    }
    try {
      const { data } = await adminAPI.updateInvitationSettings({
        mode,
        testEmails: testEmails.split(/[\s,;]+/).filter(Boolean),
      });
      setSavedMode(data.mode);
      setTestEmails(data.testEmails.join('\n'));
      toast.success(t('Αποθηκεύτηκε', 'Saved'));
    } catch (err) {
      toast.error(errorText(err, t('Η αποθήκευση απέτυχε', 'Failed to save')));
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-gray-900">
          {t('Προσκλήσεις λογαριασμού', 'Account Invitations')}
        </h1>
        <p className="text-gray-500 mt-1">
          {t(
            'Πελάτες που διαθέτουν λογαριασμό αλλά δεν έχουν ορίσει ακόμη κωδικό.',
            'Customers who have an account but have not set a password yet.',
          )}
        </p>
      </div>

      <section className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="font-bold text-gray-900">{t('Αυτόματες προσκλήσεις', 'Automatic invitations')}</h2>
          <p className="text-sm text-gray-500">
            {t(
              'Στο κάτω μέρος των email επιβεβαίωσης, υπενθύμισης της προηγούμενης ημέρας και της ίδιας ημέρας, καθώς και όταν κάποιος εγγράφεται με το email ενός λογαριασμού χωρίς κωδικό.',
              'At the bottom of confirmation, day-before and same-day emails, and when someone registers with the email of an account without a password.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          {MODES.map(m => (
            <label key={m.value} className="flex items-start gap-2 cursor-pointer">
              <input
                type="radio"
                name="mode"
                className="mt-1"
                disabled={savedMode === null}
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
              />
              <span>
                <span className="block text-sm font-semibold text-gray-800">{isGreek ? m.labelEl : m.label}</span>
                <span className="block text-xs text-gray-500">{isGreek ? m.hintEl : m.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {mode === 'test' && (
          <textarea
            value={testEmails}
            onChange={e => setTestEmails(e.target.value)}
            rows={3}
            placeholder={t('Δοκιμαστικές διευθύνσεις, μία ανά γραμμή', 'Test addresses, one per line')}
            className="w-full max-w-md border border-gray-200 rounded-xl px-3 py-2 text-sm block"
          />
        )}
        <button
          type="button"
          onClick={handleSaveMode}
          disabled={savedMode === null}
          className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold disabled:opacity-50"
        >
          {t('Αποθήκευση', 'Save')}
        </button>
      </section>

      <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
        <div className="p-4 flex flex-wrap items-center gap-3 border-b border-gray-100">
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('Αναζήτηση ονόματος, email, τηλεφώνου', 'Search name, email, phone')}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm w-60"
          />
          <select
            value={show}
            onChange={e => setShow(e.target.value as 'unsent' | 'sent' | 'all')}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm"
          >
            <option value="unsent">{t('Χωρίς πρόσκληση ακόμη', 'Not invited yet')}</option>
            <option value="sent">{t('Έχουν ήδη προσκληθεί', 'Already invited')}</option>
            <option value="all">{t('Όλοι', 'All')}</option>
          </select>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={freshaOnly} onChange={e => setFreshaOnly(e.target.checked)} />{' '}
            {t('Μόνο πελάτες Fresha', 'Fresha customers only')}
          </label>
          <button
            type="button"
            onClick={loadRows}
            aria-label={t('Ανανέωση', 'Refresh')}
            className="p-2 text-gray-500 hover:text-gray-800"
          >
            <RefreshCcw size={18} className={isLoading ? 'animate-spin' : ''} />
          </button>
          <span className="text-sm text-gray-500">
            {visible.length} {t('πελάτες', 'customers')}
          </span>
          <div className="ml-auto flex items-center gap-3">
            {chosen.length > MAX_PER_SEND && (
              <span className="text-sm text-red-600">
                {isGreek ? `Έως ${MAX_PER_SEND} τη φορά` : `Up to ${MAX_PER_SEND} at a time`}
              </span>
            )}
            {chosen.length > 0 && (
              <button type="button" onClick={() => setSelected(new Set())} className="text-sm text-gray-500 underline">
                {t('Καθαρισμός', 'Clear')}
              </button>
            )}
            <button
              type="button"
              onClick={handleSend}
              disabled={isSending || isLoading || chosen.length === 0 || chosen.length > MAX_PER_SEND}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50"
            >
              <Send size={16} />
              {isSending
                ? t('Αποστολή...', 'Sending...')
                : isGreek
                ? `Αποστολή πρόσκλησης (${chosen.length})`
                : `Send invitation (${chosen.length})`}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                {[
                  '',
                  t('Πελάτης', 'Customer'),
                  'Email',
                  t('Τηλέφωνο', 'Phone'),
                  t('Ραντεβού', 'Appointments'),
                  t('Τελευταίο ραντεβού', 'Last appointment'),
                  t('Πρόσκληση', 'Invitation'),
                ].map(h => (
                  <th key={h} className="px-4 py-3 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {!isLoading && visible.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                    {t('Δεν βρέθηκαν πελάτες', 'No customers found')}
                  </td>
                </tr>
              )}
              {visible.map(r => (
                <tr key={r.id} className={r.blockedReason ? 'text-gray-400' : 'text-gray-800'}>
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`${t('Επιλογή', 'Select')} ${fullName(r)}`}
                      disabled={!!r.blockedReason}
                      checked={selected.has(r.id) && !r.blockedReason}
                      onChange={() => toggle(r.id)}
                    />
                  </td>
                  <td className="px-4 py-3 font-medium notranslate">{fullName(r) || '-'}</td>
                  <td className="px-4 py-3 notranslate">{r.email || '-'}</td>
                  <td className="px-4 py-3 notranslate">{r.phone || '-'}</td>
                  <td className="px-4 py-3">{r.appointmentCount}</td>
                  <td className="px-4 py-3">{fmt(r.lastAppointmentAt)}</td>
                  <td className="px-4 py-3">
                    {r.blockedReason
                      ? reasonText(r.blockedReason)
                      : r.invitationSentAt
                      ? `${t('Εστάλη', 'Sent')} ${fmt(r.invitationSentAt)}`
                      : t('Δεν έχει σταλεί', 'Not sent')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

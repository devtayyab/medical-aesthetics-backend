// ─── Status Config ────────────────────────────────────────────────────────────

export const STATUS_CONFIG: Record<
  string,
  { label: string; labelEl: string; bg: string; border: string; text: string; dot: string }
> = {
  PENDING: {
    label: 'Pending',
    labelEl: 'Σε αναμονή',
    bg: 'bg-orange-50',
    border: 'border-orange-400',
    text: 'text-orange-700',
    dot: 'bg-orange-400',
  },
  CONFIRMED: {
    label: 'Confirmed',
    labelEl: 'Επιβεβαιωμένο',
    bg: 'bg-emerald-50',
    border: 'border-emerald-500',
    text: 'text-emerald-700',
    dot: 'bg-emerald-500',
  },
  ARRIVED: {
    label: 'Arrived',
    labelEl: 'Ο ασθενής προσήλθε',
    bg: 'bg-blue-50',
    border: 'border-blue-500',
    text: 'text-blue-700',
    dot: 'bg-blue-500',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    labelEl: 'Σε εξέλιξη',
    bg: 'bg-indigo-50',
    border: 'border-indigo-500',
    text: 'text-indigo-700',
    dot: 'bg-indigo-500',
  },
  COMPLETED: {
    label: 'Completed',
    labelEl: 'Ολοκληρωμένο',
    bg: 'bg-purple-50',
    border: 'border-purple-600',
    text: 'text-purple-700',
    dot: 'bg-purple-600',
  },
  CANCELLED: {
    label: 'Cancelled',
    labelEl: 'Ακυρωμένο',
    bg: 'bg-red-50',
    border: 'border-red-500',
    text: 'text-red-700',
    dot: 'bg-red-500',
  },
  NO_SHOW: {
    label: 'No Show',
    labelEl: 'Μη εμφάνιση',
    bg: 'bg-gray-100',
    border: 'border-gray-400',
    text: 'text-gray-600',
    dot: 'bg-gray-400',
  },
  EXECUTED: {
    label: 'Executed',
    labelEl: 'Εκτελεσμένο',
    bg: 'bg-purple-50',
    border: 'border-purple-500',
    text: 'text-purple-700',
    dot: 'bg-purple-500',
  },
};

export const PAYMENT_STATUS_CONFIG: Record<
  string,
  { label: string; labelEl: string; bg: string; text: string }
> = {
  UNPAID: { label: 'Unpaid', labelEl: 'Ανεξόφλητο', bg: 'bg-red-100', text: 'text-red-700' },
  PAID: { label: 'Paid', labelEl: 'Εξοφλημένο', bg: 'bg-emerald-100', text: 'text-emerald-700' },
  PARTIALLY_PAID: { label: 'Partial', labelEl: 'Μερική εξόφληση', bg: 'bg-amber-100', text: 'text-amber-700' },
};

// ─── Time Slot Config ─────────────────────────────────────────────────────────

/** Height in px for one hour block (104px => 26px per 15 min so 15-min cards never overlap) */
export const HOUR_HEIGHT_PX = 104;

/** Default time slot interval in minutes */
export const SLOT_INTERVAL_MIN = 30;

/** Start and end hours shown on the grid */
export const GRID_START_HOUR = 0;
export const GRID_END_HOUR = 24;

// ─── Appointment Status Options ────────────────────────────────────────────────

export const APPOINTMENT_STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending', labelGr: 'Σε αναμονή' },
  { value: 'CONFIRMED', label: 'Confirmed', labelGr: 'Επιβεβαιωμένο' },
  { value: 'ARRIVED', label: 'Arrived', labelGr: 'Ο ασθενής προσήλθε' },
  { value: 'IN_PROGRESS', label: 'In Progress', labelGr: 'Σε εξέλιξη' },
  { value: 'COMPLETED', label: 'Completed', labelGr: 'Ολοκληρωμένο' },
  { value: 'CANCELLED', label: 'Cancelled', labelGr: 'Ακυρωμένο' },
  { value: 'NO_SHOW', label: 'No Show', labelGr: 'Μη προσέλευση' },
];

export const getAppointmentStatusLabel = (status: string, isGreek = false): string => {
  const s = (status || '').toUpperCase();
  switch (s) {
    case 'PENDING': return isGreek ? 'Σε αναμονή' : 'Pending';
    case 'CONFIRMED': return isGreek ? 'Επιβεβαιωμένο' : 'Confirmed';
    case 'ARRIVED': return isGreek ? 'Ο ασθενής προσήλθε' : 'Arrived';
    case 'IN_PROGRESS': return isGreek ? 'Σε εξέλιξη' : 'In Progress';
    case 'COMPLETED': return isGreek ? 'Ολοκληρωμένο' : 'Completed';
    case 'CANCELLED': return isGreek ? 'Ακυρωμένο' : 'Cancelled';
    case 'NO_SHOW': return isGreek ? 'Μη προσέλευση' : 'No Show';
    default: return status;
  }
};

// ─── Time Slot Options ────────────────────────────────────────────────────────

export const TIME_OPTIONS = Array.from({ length: 24 * 4 }).map((_, i) => {
  const hour = Math.floor(i / 4);
  const min = (i % 4) * 15;
  const timeStr = `${hour.toString().padStart(2, '0')}:${min.toString().padStart(2, '0')}`;
  
  return { value: timeStr, label: timeStr };
});

// ─── Duration Options ─────────────────────────────────────────────────────────

export const DURATION_OPTIONS = [
  { value: 15, label: '15 min' },
  { value: 20, label: '20 min' },
  { value: 30, label: '30 min' },
  { value: 40, label: '40 min' },
  { value: 45, label: '45 min' },
  { value: 50, label: '50 min' },
  { value: 60, label: '1 hour (60 min)' },
  { value: 75, label: '1h 15m (75 min)' },
  { value: 90, label: '1.5 hours (90 min)' },
  { value: 105, label: '1h 45m (105 min)' },
  { value: 120, label: '2 hours (120 min)' },
  { value: 135, label: '2h 15m (135 min)' },
  { value: 150, label: '2.5 hours (150 min)' },
  { value: 180, label: '3 hours' },
  { value: 210, label: '3.5 hours' },
  { value: 240, label: '4 hours' },
];

// ─── Block Reason Options ─────────────────────────────────────────────────────

export const BLOCK_REASON_OPTIONS = [
  { value: 'LUNCH_BREAK', label: 'Lunch Break', labelEl: 'Διάλειμμα' },
  { value: 'MEETING', label: 'Meeting', labelEl: 'Συνάντηση' },
  { value: 'HOLIDAY', label: 'Holiday', labelEl: 'Αργία' },
  { value: 'OTHER', label: 'Other', labelEl: 'Άλλο' },
];

// Whole-day blocks ("Block day") save these English names; shown in the page language.
const BLOCK_DAY_REASON_LABELS = [
  { value: 'CLINIC_CLOSED', label: 'Closed', labelEl: 'Κλειστά' },
  { value: 'PUBLIC_HOLIDAY', label: 'Public Holiday', labelEl: 'Αργία' },
  { value: 'STAFF_TRAINING', label: 'Staff Training', labelEl: 'Εκπαίδευση προσωπικού' },
  { value: 'MAINTENANCE', label: 'Maintenance', labelEl: 'Συντήρηση' },
];

/**
 * A block's reason is saved as the English option name ("MEETING", "LUNCH BREAK - note",
 * "Other"); this shows it in the page language. Free text typed by the user is kept as is.
 */
export const localizeBlockReason = (reason: string | null | undefined, isGreek: boolean): string => {
  const raw = (reason || '').trim();
  if (!raw) return '';
  const [head, ...rest] = raw.split(' - ');
  const key = head.trim().toUpperCase().replace(/\s+/g, '_');
  const option = BLOCK_REASON_OPTIONS.find(o => o.value === key)
    || BLOCK_DAY_REASON_LABELS.find(o => o.value === key);
  if (!option) return raw;
  const label = isGreek ? option.labelEl : option.label;
  return rest.length ? `${label} - ${rest.join(' - ')}` : label;
};

// ─── Salesperson Colors (for multi-resource view) ─────────────────────────────

export const SALESPERSON_COLORS = [
  { bg: 'bg-violet-100', text: 'text-violet-700', border: 'border-violet-300', dot: 'bg-violet-500' },
  { bg: 'bg-cyan-100', text: 'text-cyan-700', border: 'border-cyan-300', dot: 'bg-cyan-500' },
  { bg: 'bg-rose-100', text: 'text-rose-700', border: 'border-rose-300', dot: 'bg-rose-500' },
  { bg: 'bg-amber-100', text: 'text-amber-700', border: 'border-amber-300', dot: 'bg-amber-500' },
  { bg: 'bg-teal-100', text: 'text-teal-700', border: 'border-teal-300', dot: 'bg-teal-500' },
  { bg: 'bg-fuchsia-100', text: 'text-fuchsia-700', border: 'border-fuchsia-300', dot: 'bg-fuchsia-500' },
  { bg: 'bg-lime-100', text: 'text-lime-700', border: 'border-lime-300', dot: 'bg-lime-500' },
  { bg: 'bg-sky-100', text: 'text-sky-700', border: 'border-sky-300', dot: 'bg-sky-500' },
];

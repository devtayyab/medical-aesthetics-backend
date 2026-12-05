// ─── Status Config ────────────────────────────────────────────────────────────

export const STATUS_CONFIG: Record<
  string,
  { label: string; labelGr: string; bg: string; border: string; text: string; dot: string }
> = {
  PENDING: {
    label: 'Pending',
    labelGr: 'Σε αναμονή',
    bg: 'bg-orange-50',
    border: 'border-orange-400',
    text: 'text-orange-700',
    dot: 'bg-orange-400',
  },
  CONFIRMED: {
    label: 'Confirmed',
    labelGr: 'Επιβεβαιωμένο',
    bg: 'bg-emerald-50',
    border: 'border-emerald-500',
    text: 'text-emerald-700',
    dot: 'bg-emerald-500',
  },
  ARRIVED: {
    label: 'Arrived',
    labelGr: 'Προσήλθε',
    bg: 'bg-blue-50',
    border: 'border-blue-500',
    text: 'text-blue-700',
    dot: 'bg-blue-500',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    labelGr: 'Σε εξέλιξη',
    bg: 'bg-indigo-50',
    border: 'border-indigo-500',
    text: 'text-indigo-700',
    dot: 'bg-indigo-500',
  },
  COMPLETED: {
    label: 'Completed',
    labelGr: 'Ολοκληρωμένο',
    bg: 'bg-purple-50',
    border: 'border-purple-600',
    text: 'text-purple-700',
    dot: 'bg-purple-600',
  },
  CANCELLED: {
    label: 'Cancelled',
    labelGr: 'Ακυρωμένο',
    bg: 'bg-red-50',
    border: 'border-red-500',
    text: 'text-red-700',
    dot: 'bg-red-500',
  },
  NO_SHOW: {
    label: 'No Show',
    labelGr: 'Μη προσέλευση',
    bg: 'bg-gray-100',
    border: 'border-gray-400',
    text: 'text-gray-600',
    dot: 'bg-gray-400',
  },
  EXECUTED: {
    label: 'Executed',
    labelGr: 'Εκτελεσμένο',
    bg: 'bg-purple-50',
    border: 'border-purple-500',
    text: 'text-purple-700',
    dot: 'bg-purple-500',
  },
};

export const PAYMENT_STATUS_CONFIG: Record<
  string,
  { label: string; labelGr: string; bg: string; text: string }
> = {
  UNPAID: { label: 'Unpaid', labelGr: 'Ανεξόφλητο', bg: 'bg-red-100', text: 'text-red-700' },
  PAID: { label: 'Paid', labelGr: 'Εξοφλημένο', bg: 'bg-emerald-100', text: 'text-emerald-700' },
  PARTIALLY_PAID: { label: 'Partial', labelGr: 'Μερική εξόφληση', bg: 'bg-amber-100', text: 'text-amber-700' },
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
  { value: 15, label: '15 min', labelGr: '15 λεπτά' },
  { value: 30, label: '30 min', labelGr: '30 λεπτά' },
  { value: 45, label: '45 min', labelGr: '45 λεπτά' },
  { value: 60, label: '1 hour', labelGr: '1 ώρα' },
  { value: 90, label: '1.5 hours', labelGr: '1,5 ώρα' },
  { value: 120, label: '2 hours', labelGr: '2 ώρες' },
  { value: 180, label: '3 hours', labelGr: '3 ώρες' },
];

// ─── Block Reason Options ─────────────────────────────────────────────────────

export const BLOCK_REASON_OPTIONS = [
  { value: 'LUNCH_BREAK', label: 'Lunch Break', labelGr: 'Διάλειμμα για φαγητό' },
  { value: 'MEETING', label: 'Meeting', labelGr: 'Συνάντηση' },
  { value: 'HOLIDAY', label: 'Holiday', labelGr: 'Αργία' },
  { value: 'OTHER', label: 'Other', labelGr: 'Άλλο' },
];

// ─── Provider Colors (for multi-resource view) ─────────────────────────────

export const PROVIDER_COLORS = [
  { bg: 'bg-violet-100', text: 'text-violet-700', border: 'border-violet-300', dot: 'bg-violet-500' },
  { bg: 'bg-cyan-100', text: 'text-cyan-700', border: 'border-cyan-300', dot: 'bg-cyan-500' },
  { bg: 'bg-rose-100', text: 'text-rose-700', border: 'border-rose-300', dot: 'bg-rose-500' },
  { bg: 'bg-amber-100', text: 'text-amber-700', border: 'border-amber-300', dot: 'bg-amber-500' },
  { bg: 'bg-teal-100', text: 'text-teal-700', border: 'border-teal-300', dot: 'bg-teal-500' },
  { bg: 'bg-fuchsia-100', text: 'text-fuchsia-700', border: 'border-fuchsia-300', dot: 'bg-fuchsia-500' },
  { bg: 'bg-lime-100', text: 'text-lime-700', border: 'border-lime-300', dot: 'bg-lime-500' },
  { bg: 'bg-sky-100', text: 'text-sky-700', border: 'border-sky-300', dot: 'bg-sky-500' },
];

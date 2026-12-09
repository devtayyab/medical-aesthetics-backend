// One list of lead statuses (label, Greek label, badge colours) for every CRM screen.
export interface LeadStatusOption {
  value: string;
  label: string;
  labelEl: string;
  badge: string;
}

export const LEAD_STATUSES: LeadStatusOption[] = [
  { value: 'new', label: 'New', labelEl: 'Νέο', badge: 'bg-blue-50 text-blue-700 border-blue-100' },
  { value: 'contacted', label: 'Contacted', labelEl: 'Σε επικοινωνία', badge: 'bg-amber-50 text-amber-700 border-amber-100' },
  { value: 'appointment_scheduled', label: 'Appointment Booked', labelEl: 'Κλείστηκε ραντεβού', badge: 'bg-indigo-50 text-indigo-700 border-indigo-100' },
  { value: 'converted', label: 'Converted', labelEl: 'Πελάτης', badge: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
  { value: 'wrong_number', label: 'Wrong Number', labelEl: 'Λάθος αριθμός', badge: 'bg-yellow-50 text-yellow-800 border-yellow-200' },
  { value: 'lost', label: 'Lost', labelEl: 'Χαμένο', badge: 'bg-gray-50 text-gray-500 border-gray-100' },
];

// Older statuses that are shown as "Contacted"
const LEGACY_CONTACTED = ['follow_up', 'qualified', 'in_conversation'];

const findStatus = (status?: string | null): LeadStatusOption | undefined => {
  const key = String(status || '').toLowerCase();
  return LEAD_STATUSES.find((s) => s.value === (LEGACY_CONTACTED.includes(key) ? 'contacted' : key));
};

export const leadStatusLabel = (status?: string | null, greek = false): string => {
  const found = findStatus(status);
  if (!found) return String(status || '').replace(/_/g, ' ');
  return greek ? found.labelEl : found.label;
};

export const leadStatusBadge = (status?: string | null): string =>
  (findStatus(status) || LEAD_STATUSES[0]).badge;

export const leadStatusOptions = (greek = false): { value: string; label: string }[] =>
  LEAD_STATUSES.map((s) => ({ value: s.value, label: greek ? s.labelEl : s.label }));

// Display names of user roles (the raw role value such as "clinic_owner" is never shown).
const ROLE_LABELS: Record<string, { en: string; el: string }> = {
  client: { en: 'Client', el: 'Πελάτης' },
  salesperson: { en: 'Salesperson', el: 'Πωλητής' },
  manager: { en: 'Manager', el: 'Διευθυντής' },
  admin: { en: 'Admin', el: 'Διαχειριστής' },
  super_admin: { en: 'Super Admin', el: 'Κεντρικός Διαχειριστής' },
  clinic_owner: { en: 'Clinic Owner', el: 'Ιδιοκτήτης κλινικής' },
  doctor: { en: 'Doctor', el: 'Ιατρός' },
  secretariat: { en: 'Secretariat', el: 'Γραμματεία' },
};

export const roleLabel = (role?: string | null, greek = false): string => {
  const key = String(role || '').toLowerCase();
  const found = ROLE_LABELS[key];
  if (!found) return String(role || '').replace(/_/g, ' ');
  return greek ? found.el : found.en;
};

// One place that decides which name a chat shows, so the list, the header and the message
// bubbles always agree and never render an empty or "undefined" name.

const clean = (v: unknown): string => {
  const s = String(v ?? '').trim();
  return s === 'undefined' || s === 'null' ? '' : s;
};

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Beauty Doctors',
  admin: 'Beauty Doctors',
  manager: 'Beauty Doctors',
  salesperson: 'Beauty Doctors',
  clinic_owner: 'Clinic',
  doctor: 'Doctor',
  secretariat: 'Secretariat',
  client: 'Client',
};

/** First + last name; when the account has no name, its email, then its role. */
export const personName = (u: any): string => {
  if (!u) return '';
  const full = [clean(u.firstName), clean(u.lastName)].filter(Boolean).join(' ');
  if (full) return full;
  const email = clean(u.email);
  if (email) return email;
  return ROLE_LABELS[clean(u.role).toLowerCase()] || '';
};

const others = (conversation: any, myId?: string | null): any[] =>
  (conversation?.participants || [])
    .filter((p: any) => String(p?.user?.id ?? p?.userId ?? '') !== String(myId ?? ''))
    .map((p: any) => p?.user)
    .filter(Boolean);

/** The other person's name; for a group, everybody else's names. */
export const conversationName = (conversation: any, myId?: string | null): string => {
  const names = others(conversation, myId).map(personName).filter(Boolean);
  if (names.length > 0) return names.join(', ');
  return clean(conversation?.title) || 'Beauty Doctors Support';
};

export const conversationInitials = (conversation: any, myId?: string | null): string => {
  const people = others(conversation, myId);
  if (people.length === 1) {
    const u = people[0];
    const letters = `${clean(u.firstName)[0] || ''}${clean(u.lastName)[0] || ''}`;
    if (letters) return letters.toUpperCase();
  }
  const name = conversationName(conversation, myId);
  const parts = name.split(/[\s,]+/).filter(Boolean);
  if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'BD';
};

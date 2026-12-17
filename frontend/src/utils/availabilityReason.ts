// Weekday with its article in the accusative ("on Sunday" = «την Κυριακή»), keyed like WEEKDAY_KEYS.
const GREEK_WEEKDAY_ACCUSATIVE: Record<string, string> = {
  sunday: "την Κυριακή",
  monday: "τη Δευτέρα",
  tuesday: "την Τρίτη",
  wednesday: "την Τετάρτη",
  thursday: "την Πέμπτη",
  friday: "την Παρασκευή",
  saturday: "το Σάββατο",
};

// The availability API explains an empty day in English only; show it in Greek when Greek is selected.
// An explanation that is not recognised is hidden in Greek (the "no availability" line above it stays).
export const localizeAvailabilityReason = (reason: string | null | undefined, isGreek: boolean): string | null => {
  if (!reason) return null;
  if (!isGreek) return reason;
  const text = reason.trim();
  const weekday = (name: string) => GREEK_WEEKDAY_ACCUSATIVE[name.toLowerCase()];
  let m = text.match(/^Clinic is closed on (\w+)\.?$/i);
  if (m && weekday(m[1])) return `Η κλινική είναι κλειστή ${weekday(m[1])}`;
  m = text.match(/^(?:No business hours configured|Business hours missing open\/close times) for (\w+)\.?$/i);
  if (m && weekday(m[1])) return `Η κλινική δεν έχει ορίσει ωράριο για ${weekday(m[1])}`;
  m = text.match(/^Service duration \((\d+) min\) is too long for the available time window \((.+)\)$/i);
  if (m) return `Η διάρκεια της θεραπείας (${m[1]} λεπτά) δεν χωράει στο ωράριο της κλινικής (${m[2]})`;
  if (/^No doctors or practitioners available at this clinic yet/i.test(text)) return "Δεν υπάρχουν ακόμη διαθέσιμοι γιατροί σε αυτή την κλινική.";
  if (/^All available slots are in the past/i.test(text)) return "Οι διαθέσιμες ώρες αυτής της ημέρας έχουν περάσει. Επιλέξτε μελλοντική ημερομηνία.";
  if (/^No doctors are available for the selected date/i.test(text)) return "Δεν υπάρχει διαθέσιμος γιατρός για την επιλεγμένη ημερομηνία. Επιλέξτε άλλη ημέρα.";
  return null;
};

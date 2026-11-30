/**
 * Treatment pages live at /treatment/<name-as-slug>-<id>, e.g. /treatment/ρινοπλαστική-3f2b…
 * The id at the end is what identifies the treatment; the older /treatment/<id> links keep working.
 * Same rules as the backend (src/modules/seo/seo-shell.util.ts), which builds the sitemap.
 */

const UUID_AT_END = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** URL-friendly form of a name that keeps Greek letters: "Botox Μετώπου" -> "botox-μετώπου". */
export const slugify = (name?: string | null): string =>
  String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9Ͱ-Ͽἀ-῿]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

export const treatmentPath = (treatment: { id: string; name?: string | null }): string => {
  const slug = slugify(treatment.name);
  return `/treatment/${slug ? `${slug}-` : ''}${treatment.id}`;
};

/** The treatment id from the URL part after /treatment/ (with or without the name in front). */
export const treatmentIdFromParam = (param?: string | null): string => {
  const value = String(param || '');
  const match = UUID_AT_END.exec(value);
  return match ? match[1] : value;
};

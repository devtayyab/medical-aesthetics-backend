/**
 * Helpers for serving the web app's HTML shell with the right <title>, description and HTTP
 * status for each URL (the app itself is rendered in the browser, so without this every URL
 * answers with the same head and with 200, also for pages that do not exist).
 */

const UUID_AT_END = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** "/treatment/botox-<uuid>" and the older "/treatment/<uuid>" both give the uuid. */
export function trailingUuid(segment: string): string | null {
  const match = UUID_AT_END.exec(String(segment || ''));
  return match ? match[1] : null;
}

/** URL-friendly form of a name that keeps Greek letters: "Botox Μετώπου" -> "botox-μετώπου". */
export function slugify(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9Ͱ-Ͽἀ-῿]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function treatmentPath(treatment: { id: string; name?: string | null }): string {
  const slug = slugify(treatment.name || '');
  return `/treatment/${slug ? `${slug}-` : ''}${treatment.id}`;
}

// Pages of the web app that exist at exactly this path. Keep in step with frontend/src/App.tsx.
const EXACT_ROUTES = new Set([
  '/', '/about', '/about-us', '/appointment/booking', '/appointments', '/articles', '/blog', '/booking',
  '/booking-confirmation', '/change-password', '/chat', '/checkout', '/clinic', '/clinicpage', '/contact',
  '/cookie-policy', '/crm', '/for-clinics', '/forgot-password', '/gift-card', '/gift-card-terms', '/history',
  '/invite-friend', '/legal', '/login', '/medical-disclaimer', '/messages', '/my-account', '/notifications',
  '/partners', '/payment/failure', '/payment/success', '/payments', '/personal-details', '/privacy-policy',
  '/provider-terms', '/register', '/reset-password', '/reviews', '/search', '/services', '/set-password',
  '/settings', '/support', '/terms', '/terms-of-use', '/treatments', '/verify-email',
]);

// Staff areas and detail pages: anything below these prefixes is left to the app to judge.
const OPEN_PREFIXES = ['/admin/', '/crm/', '/clinic/'];

export type RouteKind = 'page' | 'treatment' | 'article' | 'unknown';

export function classifyRoute(pathname: string): RouteKind {
  if (EXACT_ROUTES.has(pathname)) return 'page';
  if (/^\/treatment\/[^/]+$/.test(pathname)) return 'treatment';
  if (/^\/(?:blog|articles)\/[^/]+$/.test(pathname)) return 'article';
  if (OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return 'page';
  return 'unknown';
}

const escapeAttr = (value: string) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export interface ShellMeta {
  title: string;
  description: string;
  image: string;
  ogType: string;
  canonicalUrl: string;
  /** Tells search engines not to index this URL (pages that do not exist). */
  noindex?: boolean;
}

/** Rewrites the head of the shell for one URL; everything else in the file is left as built. */
export function injectMeta(html: string, meta: ShellMeta): string {
  const title = escapeAttr(meta.title);
  const description = escapeAttr(meta.description);
  const url = escapeAttr(meta.canonicalUrl);
  const image = escapeAttr(meta.image);
  const replaceTag = (source: string, pattern: RegExp, tag: string) => (pattern.test(source) ? source.replace(pattern, tag) : source);

  let out = html;
  out = replaceTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`);
  out = replaceTag(out, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${description}" />`);
  out = replaceTag(out, /<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${url}" />`);
  out = replaceTag(out, /<meta\s+property="og:type"[^>]*>/i, `<meta property="og:type" content="${escapeAttr(meta.ogType)}" />`);
  out = replaceTag(out, /<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${title}" />`);
  out = replaceTag(out, /<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${description}" />`);
  out = replaceTag(out, /<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${url}" />`);
  out = replaceTag(out, /<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${image}" />`);
  out = replaceTag(out, /<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${title}" />`);
  out = replaceTag(out, /<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${description}" />`);
  out = replaceTag(out, /<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${image}" />`);
  if (meta.noindex) {
    out = out.replace(/<\/head>/i, `  <meta name="robots" content="noindex" />\n  </head>`);
  }
  return out;
}

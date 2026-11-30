import { Controller, Get, Header, Headers, Logger, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import axios from 'axios';
import { classifyRoute, injectMeta, ShellMeta, trailingUuid, treatmentPath } from './seo-shell.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Public } from '../../common/decorators/public.decorator';
import { Treatment } from '../clinics/entities/treatment.entity';
import { TreatmentCategory } from '../clinics/entities/treatment-category.entity';
import { BlogPost } from '../clinics/entities/blog.entity';
import { ApiExcludeController } from '@nestjs/swagger';

const SITE_URL = (process.env.FRONTEND_URL || 'https://beautydoctors.gr').replace(/\/$/, '');
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.jpg`;
const DEFAULT_TITLE = 'BeautyDoctors | Ιατρική Αισθητική & Πλαστική Χειρουργική';
const DEFAULT_DESC =
  'Ανακαλύψτε πιστοποιημένους ιατρούς, κλινικές και θεραπείες αισθητικής ιατρικής, δερματολογίας και πλαστικής χειρουργικής σε Ελλάδα και Κύπρο. Κλείστε το ραντεβού σας εύκολα στο BeautyDoctors.';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHtmlAndTruncate(input?: string | null, maxLen = 160): string {
  const clean = String(input || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function resolveAbsoluteImage(imageUrl?: string | null): string {
  const raw = String(imageUrl || '').trim();
  if (!raw || raw.includes('placehold')) return DEFAULT_OG_IMAGE;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return `${SITE_URL}${raw}`;
  return `${SITE_URL}/${raw}`;
}

const STATIC_PAGE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
  },
  '/treatments': {
    title: 'Θεραπείες Αισθητικής Ιατρικής | BeautyDoctors',
    description:
      'Εξερευνήστε όλες τις επεμβατικές και μη επεμβατικές θεραπείες προσώπου, σώματος, δερματολογίας, πλαστικής χειρουργικής και ευεξίας στο BeautyDoctors.',
  },
  '/search': {
    title: 'Αναζήτηση Θεραπειών | BeautyDoctors',
    description:
      'Αναζητήστε και συγκρίνετε θεραπείες αισθητικής ιατρικής, δερματολογίας και πλαστικής χειρουργικής από πιστοποιημένες κλινικές.',
  },
  '/blog': {
    title: 'Άρθρα & Ενημέρωση | BeautyDoctors',
    description:
      'Διαβάστε ιατρικά άρθρα, οδηγούς θεραπειών και συμβουλές αισθητικής ιατρικής από ειδικούς ιατρούς του BeautyDoctors.',
  },
  '/articles': {
    title: 'Άρθρα & Ενημέρωση | BeautyDoctors',
    description:
      'Διαβάστε ιατρικά άρθρα, οδηγούς θεραπειών και συμβουλές αισθητικής ιατρικής από ειδικούς ιατρούς του BeautyDoctors.',
  },
  '/about-us': {
    title: 'Σχετικά με εμάς | BeautyDoctors',
    description:
      'Μάθετε πώς το BeautyDoctors (Beautydoctors O.E.) συνδέει ασθενείς με πιστοποιημένους ιατρούς και κλινικές αισθητικής ιατρικής.',
  },
  '/about': {
    title: 'Σχετικά με εμάς | BeautyDoctors',
    description:
      'Μάθετε πώς το BeautyDoctors (Beautydoctors O.E.) συνδέει ασθενείς με πιστοποιημένους ιατρούς και κλινικές αισθητικής ιατρικής.',
  },
  '/contact': {
    title: 'Επικοινωνία | BeautyDoctors',
    description:
      'Επικοινωνήστε με την ομάδα υποστήριξης του BeautyDoctors για ερωτήσεις σχετικά με ραντεβού, λογαριασμούς ή συνεργασίες κλινικών.',
  },
  '/support': {
    title: 'Κέντρο Βοήθειας & Υποστήριξη | BeautyDoctors',
    description:
      'Απαντήσεις σε συχνές ερωτήσεις για κρατήσεις ραντεβού, ακυρώσεις και πληρωμές μέσω Viva και στην κλινική.',
  },
  '/for-clinics': {
    title: 'Για Ιατρικές Κλινικές & Ιατρούς | BeautyDoctors',
    description:
      'Ενταχθείτε στο πιστοποιημένο δίκτυο συνεργατών του BeautyDoctors και αναπτύξτε την ιατρική σας δραστηριότητα.',
  },
  '/partners': {
    title: 'Για Ιατρικές Κλινικές & Ιατρούς | BeautyDoctors',
    description:
      'Ενταχθείτε στο πιστοποιημένο δίκτυο συνεργατών του BeautyDoctors και αναπτύξτε την ιατρική σας δραστηριότητα.',
  },
  '/terms-of-use': {
    title: 'Όροι Χρήσης | BeautyDoctors',
    description: 'Διαβάστε τους Όρους Χρήσης της ψηφιακής πλατφόρμας BeautyDoctors.',
  },
  '/privacy-policy': {
    title: 'Πολιτική Απορρήτου | BeautyDoctors',
    description: 'Ενημερωθείτε για την Πολιτική Απορρήτου και την προστασία προσωπικών δεδομένων (GDPR) στο BeautyDoctors.',
  },
  '/medical-disclaimer': {
    title: 'Ιατρική Επισήμανση | BeautyDoctors',
    description: 'Σημαντική ιατρική επισήμανση σχετικά με την ανεξάρτητη ιατρική αξιολόγηση από τους θεράποντες ιατρούς.',
  },
  '/gift-card-terms': {
    title: 'Όροι Δωροκαρτών | BeautyDoctors',
    description: 'Όροι αγοράς, έκδοσης, εξαργύρωσης και ισχύος των Δωροκαρτών BeautyDoctors.',
  },
  '/cookie-policy': {
    title: 'Πολιτική Cookies | BeautyDoctors',
    description: 'Πληροφορίες σχετικά με τη χρήση cookies στην ιστοσελίδα BeautyDoctors.',
  },
};

@ApiExcludeController()
@Controller('seo')
export class SeoController {
  constructor(
    @InjectRepository(Treatment)
    private readonly treatmentsRepo: Repository<Treatment>,
    @InjectRepository(TreatmentCategory)
    private readonly categoriesRepo: Repository<TreatmentCategory>,
    @InjectRepository(BlogPost)
    private readonly blogRepo: Repository<BlogPost>,
  ) {}

  @Public()
  @Get('sitemap.xml')
  @Header('Content-Type', 'application/xml; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=3600')
  async getSitemap(): Promise<string> {
    const today = new Date().toISOString().split('T')[0];

    const [treatments, categories, posts] = await Promise.all([
      this.treatmentsRepo
        .createQueryBuilder('t')
        .select(['t.id', 't.name', 't.updatedAt'])
        .where('t.isActive = :active', { active: true })
        .andWhere("LOWER(CAST(t.status AS text)) = 'approved'")
        .orderBy('t.name', 'ASC')
        .getMany(),
      this.categoriesRepo
        .createQueryBuilder('c')
        .select(['c.name', 'c.updatedAt'])
        .where('c.isActive = :active', { active: true })
        .andWhere("LOWER(CAST(c.status AS text)) = 'approved'")
        .orderBy('c.sortOrder', 'ASC')
        .addOrderBy('c.name', 'ASC')
        .getMany(),
      this.blogRepo
        .createQueryBuilder('p')
        .select(['p.slug', 'p.updatedAt', 'p.publishedAt'])
        .where('p.isPublished = :pub', { pub: true })
        .orderBy('p.publishedAt', 'DESC')
        .getMany()
        .catch(() => [] as BlogPost[]),
    ]);

    const urls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [
      { loc: `${SITE_URL}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
      { loc: `${SITE_URL}/treatments`, lastmod: today, changefreq: 'daily', priority: '0.9' },
      { loc: `${SITE_URL}/search`, lastmod: today, changefreq: 'daily', priority: '0.9' },
      { loc: `${SITE_URL}/blog`, lastmod: today, changefreq: 'weekly', priority: '0.8' },
      { loc: `${SITE_URL}/about-us`, lastmod: today, changefreq: 'monthly', priority: '0.7' },
      { loc: `${SITE_URL}/for-clinics`, lastmod: today, changefreq: 'monthly', priority: '0.7' },
      { loc: `${SITE_URL}/contact`, lastmod: today, changefreq: 'monthly', priority: '0.7' },
      { loc: `${SITE_URL}/support`, lastmod: today, changefreq: 'monthly', priority: '0.6' },
      { loc: `${SITE_URL}/terms-of-use`, lastmod: today, changefreq: 'yearly', priority: '0.4' },
      { loc: `${SITE_URL}/privacy-policy`, lastmod: today, changefreq: 'yearly', priority: '0.4' },
      { loc: `${SITE_URL}/medical-disclaimer`, lastmod: today, changefreq: 'yearly', priority: '0.4' },
      { loc: `${SITE_URL}/gift-card-terms`, lastmod: today, changefreq: 'yearly', priority: '0.4' },
      { loc: `${SITE_URL}/cookie-policy`, lastmod: today, changefreq: 'yearly', priority: '0.4' },
    ];

    for (const c of categories) {
      if (!c.name) continue;
      const lastmod = c.updatedAt ? new Date(c.updatedAt).toISOString().split('T')[0] : today;
      urls.push({
        loc: `${SITE_URL}/search?category=${encodeURIComponent(c.name)}`,
        lastmod,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }

    for (const t of treatments) {
      const lastmod = t.updatedAt ? new Date(t.updatedAt).toISOString().split('T')[0] : today;
      urls.push({
        loc: `${SITE_URL}${encodeURI(treatmentPath(t))}`,
        lastmod,
        changefreq: 'weekly',
        priority: '0.85',
      });
    }

    for (const p of posts) {
      if (!p.slug) continue;
      const dt = p.updatedAt || p.publishedAt;
      const lastmod = dt ? new Date(dt).toISOString().split('T')[0] : today;
      urls.push({
        loc: `${SITE_URL}/blog/${encodeURIComponent(p.slug)}`,
        lastmod,
        changefreq: 'monthly',
        priority: '0.75',
      });
    }

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map(
        (u) =>
          `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
      ),
      '</urlset>',
    ].join('\n');
  }

  /** Title, description, image and existence of one web app URL. */
  private async resolvePageMeta(rawPath: string): Promise<ShellMeta & { found: boolean }> {
    let pathname = '/';
    let searchParams = new URLSearchParams();

    try {
      const parsed = new URL(rawPath.startsWith('http') ? rawPath : `${SITE_URL}${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`);
      pathname = parsed.pathname.replace(/\/+$/, '') || '/';
      searchParams = parsed.searchParams;
    } catch {
      pathname = '/';
    }

    let title = DEFAULT_TITLE;
    let description = DEFAULT_DESC;
    let image = DEFAULT_OG_IMAGE;
    let ogType = 'website';
    let canonicalUrl = `${SITE_URL}${pathname === '/' ? '/' : pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;

    const treatmentMatch = pathname.match(/^\/treatment\/([^/]+)$/);
    const treatmentId = treatmentMatch ? trailingUuid(treatmentMatch[1]) : null;
    let found = classifyRoute(pathname) !== 'unknown';
    const blogMatch = pathname.match(/^\/(?:blog|articles)\/([^/]+)$/);

    if (treatmentMatch) {
      found = false;
      const treatment = !treatmentId ? null : await this.treatmentsRepo.findOne({
        where: { id: treatmentId || undefined },
        relations: ['categoryRef'],
      });
      if (treatment && treatment.isActive) {
        found = true;
        canonicalUrl = `${SITE_URL}${encodeURI(treatmentPath(treatment))}`;
        const cat = treatment.categoryRef?.name || treatment.category;
        title = `${treatment.name} | BeautyDoctors`;
        description =
          stripHtmlAndTruncate(treatment.shortDescription || treatment.fullDescription, 160) ||
          `Ανακαλύψτε τη θεραπεία ${treatment.name}${cat ? ` (${cat})` : ''} από πιστοποιημένους ιατρούς και κλινικές στο BeautyDoctors.`;
        image = resolveAbsoluteImage(treatment.imageUrl);
      }
    } else if (blogMatch) {
      found = false;
      const slug = decodeURIComponent(blogMatch[1]);
      const post = await this.blogRepo.findOne({ where: { slug, isPublished: true } }).catch(() => null);
      if (post) {
        found = true;
        title = `${post.title} | BeautyDoctors`;
        description = stripHtmlAndTruncate(post.content, 160) || DEFAULT_DESC;
        image = resolveAbsoluteImage(post.imageUrl);
        ogType = 'article';
      }
    } else if (pathname === '/search' && searchParams.get('category')) {
      const cat = searchParams.get('category')!.trim();
      title = `${cat} – Θεραπείες | BeautyDoctors`;
      description = `Ανακαλύψτε θεραπείες στην κατηγορία ${cat} από πιστοποιημένους ιατρούς και κλινικές στο BeautyDoctors.`;
    } else if (STATIC_PAGE_META[pathname]) {
      title = STATIC_PAGE_META[pathname].title;
      description = STATIC_PAGE_META[pathname].description;
    }

    return { title, description, image, ogType, canonicalUrl, found };
  }

  private readonly logger = new Logger(SeoController.name);
  private shellCache: { html: string; at: number } | null = null;

  /** The built index.html of the web app, read from the web container and kept for a minute. */
  private async loadShell(): Promise<string> {
    if (this.shellCache && Date.now() - this.shellCache.at < 60_000) return this.shellCache.html;
    const url = process.env.SPA_SHELL_URL || 'http://frontend/index.html';
    const response = await axios.get<string>(url, { timeout: 3000, responseType: 'text', transformResponse: (data) => data });
    const html = String(response.data || '');
    if (!html.includes('<div id="root"')) throw new Error('unexpected shell content');
    this.shellCache = { html, at: Date.now() };
    return html;
  }

  /**
   * The web app's HTML for one URL, with that page's own title and description and a real 404
   * status for pages that do not exist (the app then shows its "not found" screen).
   * nginx sends page requests here and falls back to the plain index.html if this fails.
   */
  @Public()
  @Get('shell')
  async getShell(
    @Res() res: Response,
    @Query('path') queryPath?: string,
    @Headers('x-original-uri') originalUri?: string,
  ): Promise<void> {
    try {
      const [html, meta] = await Promise.all([this.loadShell(), this.resolvePageMeta(queryPath || originalUri || '/')]);
      const { found, ...shellMeta } = meta;
      res
        .status(found ? 200 : 404)
        .set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
        .send(injectMeta(html, found ? shellMeta : { ...shellMeta, title: 'Η σελίδα δεν βρέθηκε | BeautyDoctors', noindex: true }));
    } catch (error: any) {
      this.logger.warn(`Shell for "${queryPath || originalUri}" not served: ${error?.message || error}`);
      res.status(502).set('Content-Type', 'text/plain; charset=utf-8').send('shell unavailable');
    }
  }

  /**
   * Serves lightweight server-rendered OpenGraph / Twitter / Meta HTML for link preview crawlers
   * (Facebook, Viber, WhatsApp, Twitter, LinkedIn, Telegram) that do not execute client JS.
   */
  @Public()
  @Get('og-preview')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=300')
  async getOgPreview(
    @Query('path') queryPath?: string,
    @Headers('x-original-uri') originalUri?: string,
  ): Promise<string> {
    const { title, description, image, ogType, canonicalUrl } = await this.resolvePageMeta(queryPath || originalUri || '/');

    return `<!doctype html>
<html lang="el">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:type" content="${escapeHtml(ogType)}" />
  <meta property="og:locale" content="el_GR" />
  <meta property="og:site_name" content="BeautyDoctors" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(image)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(image)}" />
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(description)}</p>
</body>
</html>`;
  }
}

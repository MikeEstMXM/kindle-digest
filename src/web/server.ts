import { createRequire } from 'node:module';
import { readFileSync, createReadStream } from 'node:fs';
import { DateTime } from 'luxon';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import type { AppContext } from '../app/context.js';
import { resolveSettings, parseDeliveryMode } from '../app/settings.js';
import JSZip from 'jszip';
import {
  enqueueFolder,
  enqueueDue,
  buildFolderEpub,
  buildAllEpubs,
  todayIso,
} from '../digest/service.js';
import { fetchAllFeeds, fetchFeed } from '../rss/fetcher.js';
import { parseOpml } from '../rss/opml.js';
import type { DailyScheduler } from '../scheduler/runner.js';
import {
  layout,
  dashboard,
  deliveryPanel,
  noFeedsPrompt,
  settingsPage,
  feedsPage,
  sendResults,
  articleRowFragment,
  type DashboardFolder,
} from './views.js';
import type { TemplateId } from '../cover/hash.js';
import { registerAuth, type AuthOptions } from '../auth/index.js';
import { registerIssueRoutes } from '../issues/routes.js';
import { registerDsRoutes, type NavKey } from './chrome.js';

const require = createRequire(import.meta.url);
const HTMX_JS = readFileSync(require.resolve('htmx.org/dist/htmx.min.js'), 'utf8');

const COMMON_TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Sydney',
  'UTC',
];

/** A request URL that is safe to log: the CSRF token is a secret of the session it belongs to. */
export function scrubUrl(url: string): string {
  return url.replace(/([?&]_csrf=)[^&]*/g, '$1[token]');
}

export function buildServer(
  ctx: AppContext,
  scheduler?: DailyScheduler,
  opts: { auth?: AuthOptions; logStream?: { write(line: string): void } } = {},
): FastifyInstance {
  const app = Fastify({
    logger: {
      level: 'info',
      ...(opts.logStream ? { stream: opts.logStream } : {}),
      serializers: {
        // Fastify's usual request line, minus the CSRF token an upload carries in its URL.
        req: (req: FastifyRequest) => ({
          method: req.method,
          url: scrubUrl(req.url),
          host: req.headers.host,
          remoteAddress: req.ip,
          remotePort: req.socket?.remotePort,
        }),
      },
    },
    // Folder slugs are up to ~70 chars; Fastify's default param limit is 100.
    routerOptions: { maxParamLength: 300 },
  });
  app.register(formbody);
  app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024 } }); // 2 MB

  // Login, CSRF and the gate that puts every route below behind a session.
  // This must come before any route is added.
  registerAuth(app, ctx, opts.auth);

  /** A full dashboard-style page, carrying the signed-in session's CSRF token. */
  const page = (req: FastifyRequest, title: string, body: string, nav?: NavKey): string =>
    layout(title, body, req.session!.csrf, nav);

  // The design system's CSS, fonts and theme script, for every page (no session needed).
  registerDsRoutes(app);

  app.get('/vendor/htmx.min.js', async (_req, reply) => {
    reply.header('Content-Type', 'application/javascript').send(HTMX_JS);
  });

  // ─── Dashboard ──────────────────────────────────────────────────────────
  app.get('/', async (req, reply) => {
    const settings = resolveSettings(ctx.env, ctx.settings);
    const today = todayIso(settings.timezone);
    const rawDate = (req.query as Record<string, string>).date ?? '';
    const viewDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;

    const folders = ctx.feeds.folders();
    const deliveries = ctx.delivery.recent(8);
    if (folders.length === 0) {
      return reply.type('text/html').send(page(req, 'Dashboard', noFeedsPrompt(), 'today'));
    }
    try {
      const client = ctx.readerClient();
      const view: DashboardFolder[] = [];
      // Anchor article window to end of viewDate so past-date views show the right articles.
      const anchorMs = DateTime.fromISO(viewDate, { zone: settings.timezone })
        .plus({ days: 1 })
        .toMillis();
      for (const folder of folders) {
        const fs = ctx.folderSettings.get(folder);
        const windowMs = fs.cadence === 'weekly' ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
        const allArticles = await client.getRecentByFolder(folder, anchorMs - windowMs);
        if (allArticles.length === 0) continue;
        const excluded = ctx.selection.excludedIds(viewDate);
        const included = allArticles.filter((a) => !excluded.has(a.itemId));
        const excluded2 = allArticles.filter((a) => excluded.has(a.itemId));
        view.push({
          folder,
          cadence: fs.cadence,
          articles: [...included, ...excluded2].map((article) => ({
            article,
            included: !excluded.has(article.itemId),
          })),
        });
      }
      return reply
        .type('text/html')
        .send(
          page(
            req,
            'Dashboard',
            deliveryPanel(deliveries, settings.timezone) + dashboard(viewDate, view),
            'today',
          ),
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return reply.type('text/html').send(page(req, 'Dashboard', noFeedsPrompt(msg), 'today'));
    }
  });

  // ─── Toggle include/exclude ─────────────────────────────────────────────
  app.post('/toggle', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string>;
    const included = b.included === 'true';
    ctx.selection.setIncluded(b.date, b.itemId, b.folder, included);
    return reply
      .type('text/html')
      .send(
        articleRowFragment(
          b.date,
          b.folder,
          { itemId: b.itemId, title: b.title, feedTitle: b.feedTitle },
          included,
        ),
      );
  });

  // ─── Manual send ────────────────────────────────────────────────────────
  // These queue and return immediately. Building and sending inside the
  // request used to hold the connection open for the whole run (Fastify's
  // requestTimeout is 0), so a slow digest looked like a hung tab and a
  // proxy timeout looked like failure — prompting re-clicks and duplicates.
  app.post('/send/:folder', async (req, reply) => {
    const folder = decodeURIComponent((req.params as { folder: string }).folder);
    const b = (req.body ?? {}) as Record<string, string>;
    const dateOverride = /^\d{4}-\d{2}-\d{2}$/.test(b.date ?? '') ? b.date : undefined;
    try {
      const isoDate = enqueueFolder(ctx, folder, dateOverride);
      return reply.type('text/html').send(
        sendResults([
          { folder, articleCount: 0, status: 'queued', message: `Queued for ${isoDate}` },
        ]),
      );
    } catch (err) {
      return reply.type('text/html').send(
        sendResults([
          { folder, articleCount: 0, status: 'error', message: err instanceof Error ? err.message : String(err) },
        ]),
      );
    }
  });

  app.post('/send-all', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string>;
    const dateOverride = /^\d{4}-\d{2}-\d{2}$/.test(b.date ?? '') ? b.date : undefined;
    try {
      // Manual "Send all" ignores cadence — an explicit click means now.
      const folders = await enqueueDue(ctx, dateOverride, { ignoreCadence: true });
      if (folders.length === 0) {
        return reply
          .type('text/html')
          .send(sendResults([{ folder: 'All', articleCount: 0, status: 'skipped', message: 'No folders' }]));
      }
      return reply.type('text/html').send(
        sendResults(
          folders.map((folder) => ({
            folder,
            articleCount: 0,
            status: 'queued' as const,
            message: 'Queued',
          })),
        ),
      );
    } catch (err) {
      return reply.type('text/html').send(
        sendResults([
          { folder: 'All', articleCount: 0, status: 'error', message: err instanceof Error ? err.message : String(err) },
        ]),
      );
    }
  });

  // ─── Download ───────────────────────────────────────────────────────────
  app.get('/download/:folder', async (req, reply) => {
    const folder = decodeURIComponent((req.params as { folder: string }).folder);
    const rawDate = (req.query as Record<string, string>).date ?? '';
    const dateOverride = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    try {
      const built = await buildFolderEpub(ctx, folder, dateOverride);
      if (!built) return reply.code(404).type('text/plain').send('No included articles');
      return reply
        .header('Content-Type', 'application/epub+zip')
        .header('Content-Disposition', `attachment; filename="${built.filename}"`)
        .send(createReadStream(built.epubPath));
    } catch (err) {
      return reply.code(500).type('text/plain').send(err instanceof Error ? err.message : String(err));
    }
  });

  app.get('/download-all', async (req, reply) => {
    const settings = resolveSettings(ctx.env, ctx.settings);
    const rawDate = (req.query as Record<string, string>).date ?? '';
    const dateOverride = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const isoDate = dateOverride ?? todayIso(settings.timezone);
    try {
      const digests = await buildAllEpubs(ctx, dateOverride);
      if (digests.length === 0) return reply.code(404).type('text/plain').send('No articles to download');
      const zip = new JSZip();
      // Stream each EPUB in from disk rather than holding every folder's
      // archive in the heap at once.
      for (const d of digests) zip.file(d.filename, createReadStream(d.epubPath));
      return reply
        .header('Content-Type', 'application/zip')
        .header('Content-Disposition', `attachment; filename="kindle-digest-${isoDate}.zip"`)
        .send(zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE' }));
    } catch (err) {
      return reply.code(500).type('text/plain').send(err instanceof Error ? err.message : String(err));
    }
  });

  // ─── Feed management ────────────────────────────────────────────────────
  app.get('/feeds', async (req, reply) => {
    const allFeeds = ctx.feeds.all();
    const fsMap = ctx.folderSettings.allAsMap();
    return reply.type('text/html').send(page(req, 'Feeds', feedsPage(allFeeds, fsMap), 'feeds'));
  });

  app.post('/feeds/add', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string>;
    const url = (b.url ?? '').trim();
    const folder = (b.folder ?? '').trim() || 'Uncategorized';
    if (!url) return reply.redirect('/feeds');
    let feed;
    try {
      feed = ctx.feeds.add(url, url, folder);
    } catch {
      // Duplicate URL or constraint error — already in the list, just redirect.
      return reply.redirect('/feeds');
    }
    try {
      await fetchFeed(feed.id, feed.url, ctx.articles, ctx.feeds);
    } catch {
      // Non-fatal: feed saved, will retry on next refresh cycle.
    }
    return reply.redirect('/feeds');
  });

  app.post('/feeds/:id/delete', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    ctx.feeds.delete(id);
    return reply.redirect('/feeds');
  });

  app.post('/feeds/:id/move', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = (req.body ?? {}) as Record<string, string>;
    const folder = (b.folder ?? '').trim() || 'Uncategorized';
    ctx.feeds.moveToFolder(id, folder);
    return reply.redirect('/feeds');
  });

  app.post('/feeds/:folder/rename', async (req, reply) => {
    const oldName = decodeURIComponent((req.params as { folder: string }).folder);
    const b = (req.body ?? {}) as Record<string, string>;
    const newName = (b.newName ?? '').trim();
    if (newName && newName !== oldName) {
      ctx.feeds.renameFolder(oldName, newName);
      ctx.folderSettings.renameFolder(oldName, newName);
      ctx.selection.renameFolder(oldName, newName);
    }
    return reply.redirect('/feeds');
  });

  app.post('/feeds/:folder/cadence', async (req, reply) => {
    const folder = decodeURIComponent((req.params as { folder: string }).folder);
    const b = (req.body ?? {}) as Record<string, string>;
    const cadence = b.cadence === 'weekly' ? 'weekly' : 'daily';
    const deliveryDay = Math.min(6, Math.max(0, Number(b.deliveryDay ?? 0)));
    ctx.folderSettings.set(folder, cadence, deliveryDay);
    return reply.redirect('/feeds');
  });

  app.post('/feeds/:folder/cover', async (req, reply) => {
    const folder = decodeURIComponent((req.params as { folder: string }).folder);
    const b = (req.body ?? {}) as Record<string, string>;
    const VALID_TEMPLATES: TemplateId[] = ['broadsheet', 'the-drop', 'the-review', 'the-signal'];
    const coverTemplate = VALID_TEMPLATES.includes(b.coverTemplate as TemplateId)
      ? (b.coverTemplate as TemplateId)
      : null;
    const coverTheme = b.coverTheme === 'light' ? 'light' : 'dark';
    ctx.folderSettings.setCover(folder, coverTemplate, coverTheme);
    return reply.redirect('/feeds');
  });

  app.post('/feeds/refresh', async (_req, reply) => {
    void fetchAllFeeds(ctx.feeds, ctx.articles); // fire and forget
    return reply.redirect('/feeds');
  });

  app.post('/feeds/import', async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.redirect('/feeds');
    const buf = await file.toBuffer();
    const feeds = parseOpml(buf.toString('utf-8'));
    let added = 0;
    for (const f of feeds) {
      try {
        ctx.feeds.add(f.url, f.title, f.folder);
        added += 1;
      } catch {
        // duplicate URL — skip
      }
    }
    if (added > 0) void fetchAllFeeds(ctx.feeds, ctx.articles);
    return reply.redirect('/feeds');
  });

  // ─── Settings ───────────────────────────────────────────────────────────
  app.get('/settings', async (req, reply) => {
    const s = resolveSettings(ctx.env, ctx.settings);
    const tzs = [...new Set([s.timezone, ...COMMON_TIMEZONES])];
    const pw = (req.query as Record<string, unknown>).pw;
    return reply
      .type('text/html')
      .send(
        page(
          req,
          'Settings',
          settingsPage(s, tzs, typeof pw === 'string' ? pw : undefined),
          'settings',
        ),
      );
  });

  app.post('/settings', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string>;
    const keys = [
      'kindleEmail',
      'deliveryTime',
      'timezone',
      'smtpHost',
      'smtpPort',
      'smtpSecure',
      'smtpUser',
      'smtpFrom',
    ];
    for (const k of keys) if (b[k] !== undefined) ctx.settings.set(k, b[k]);
    if (b.deliveryMode !== undefined) ctx.settings.set('deliveryMode', parseDeliveryMode(b.deliveryMode));
    if (b.smtpPass) ctx.settings.set('smtpPass', b.smtpPass);
    scheduler?.stop();
    scheduler?.start();
    return reply.redirect('/settings');
  });

  registerIssueRoutes(app, ctx);

  return app;
}

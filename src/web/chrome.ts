import { readFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { escapeHtml } from '../util/html.js';

/**
 * The shared look: the vendored design system (ds/), the app bar and the
 * sign-off. Everything that touches ds/ lives here, so a re-vendor changes
 * one file's inputs and nothing else. See docs/decisions.md.
 */

const DS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ds');
const read = (...parts: string[]): string => readFileSync(join(DS_DIR, ...parts), 'utf8');

/** First 7 characters of ds/VERSION: part of every ds URL, so the files can be cached for good. */
export const DS_VERSION = read('VERSION').trim().slice(0, 7);
if (!/^[0-9a-f]{7}$/.test(DS_VERSION)) throw new Error('ds/VERSION must hold a git commit id');
export const DS = `/ds/${DS_VERSION}`;

const SIGNOFF_DIR = ['components', 'sign-off'];

/** The motto's text, from the design system's motto.json (the entry named by "current"). Never typed into a template. */
function readMotto(): { id: string; text: string } {
  const data = JSON.parse(read(...SIGNOFF_DIR, 'motto.json')) as {
    current: string;
    mottos: { id: string; text: string }[];
  };
  const entry = data.mottos.find((m) => m.id === data.current);
  if (!entry) throw new Error('motto.json has no entry for its "current" id');
  return entry;
}
const MOTTO = readMotto();

/** viewBox and path of the small figure beside MIKEESTMXM, from the vendored logo. */
function readSilhouette(): { box: string; path: string } {
  const svg = read('assets', 'logos', 'silhouette.svg');
  const box = /viewBox="([^"]+)"/.exec(svg)?.[1];
  const path = /\sd="([^"]+)"/.exec(svg)?.[1];
  if (!box || !path) throw new Error('silhouette.svg has no viewBox or path');
  return { box, path: path.replace(/\s+/g, ' ') };
}
const SILHOUETTE = readSilhouette();

/**
 * Dusk with no JavaScript: the design system's dark colours re-emitted under
 * `prefers-color-scheme`. Pages that may not run a script (sign-in, the issue
 * archive) use this instead of theme.js. Taken from ds/tokens/colors.css at
 * start-up, so the values are never copied by hand.
 */
function readDuskMedia(): string {
  const css = read('tokens', 'colors.css');
  const block = /\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(css)?.[1];
  if (!block) throw new Error('colors.css has no [data-theme="dark"] block');
  return `@media (prefers-color-scheme: dark) { :root { ${block.trim()} } }`;
}
export const DUSK_MEDIA_CSS = readDuskMedia();

export const THEME_COLOR_METAS =
  '<meta name="theme-color" content="#faf5ee" media="(prefers-color-scheme: light)">' +
  '<meta name="theme-color" content="#0a0830" media="(prefers-color-scheme: dark)">';

/** Stylesheets in the order the design system asks for; the page's own CSS comes after. */
export const DS_STYLESHEETS = [
  'styles.css',
  'components/thread/thread.css',
  'components/app-bar/app-bar.css',
  'components/sign-off/sign-off.css',
]
  .map((f) => `<link rel="stylesheet" href="${DS}/${f}">`)
  .join('');

export const THEME_SCRIPT = `<script src="${DS}/components/theme/theme.js"></script>`;

const dot = (large: boolean): string =>
  ` <span class="sep-dot${large ? ' sep-dot--lg' : ''}">·</span> `;

/**
 * Items on one line, joined with the design system's separator dot (the "·"
 * stays inside it, so copied text keeps a plain separator). `large` is for
 * text of 17px and up.
 */
export function joinMeta(parts: string[], large = false): string {
  return parts.map((p) => escapeHtml(p)).join(dot(large));
}

/** Same, for parts that are already HTML. */
export function joinMetaHtml(parts: string[], large = false): string {
  return parts.join(dot(large));
}

/** The thread, the motto and the signature: how every page ends. */
export function signoff(): string {
  return `<footer class="signoff" data-app="digest">
  <hr class="thread">
  <p class="signoff-motto" lang="la" data-motto="${escapeHtml(MOTTO.id)}">${escapeHtml(MOTTO.text)}</p>
  <p class="signoff-sig">
    <svg class="signoff-fig" width="12" height="16" viewBox="${escapeHtml(SILHOUETTE.box)}" aria-hidden="true" focusable="false"><path fill="currentColor" d="${escapeHtml(SILHOUETTE.path)}"/></svg>
    <span>MikeEstMXM</span>
  </p>
</footer>`;
}

/** Iconoir "settings" (regular, MIT), as in the design system's icon set. */
const SETTINGS_ICON =
  '<svg aria-hidden="true" focusable="false" stroke-width="1.5" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
  '<path d="M12 15C13.6569 15 15 13.6569 15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"></path>' +
  '<path d="M19.6224 10.3954L18.5247 7.7448L20 6L18 4L16.2647 5.48295L13.5578 4.36974L12.9353 2H10.981L10.3491 4.40113L7.70441 5.51596L6 4L4 6L5.45337 7.78885L4.3725 10.4463L2 11V13L4.40111 13.6555L5.51575 16.2997L4 18L6 20L7.79116 18.5403L10.397 19.6123L11 22H13L13.6045 19.6132L16.2551 18.5155C16.6969 18.8313 18 20 18 20L20 18L18.5159 16.2494L19.6139 13.598L21.9999 12.9772L22 11L19.6224 10.3954Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"></path>' +
  '</svg>';

/** The private home page; Digest is behind its own login, so "home" goes to the private one. */
const HOME_URL = 'https://home.g1zoolu.com';

export type NavKey = 'today' | 'feeds' | 'issues' | 'settings';

const TABS: { key: NavKey; label: string; href: string }[] = [
  { key: 'today', label: 'today', href: '/' },
  { key: 'feeds', label: 'feeds', href: '/feeds' },
  { key: 'issues', label: 'issues', href: '/issues' },
];

/** The app bar: home, the name over its thread, Settings, and the three sections. */
export function appBar(active?: NavKey): string {
  const current = (k: NavKey): string => (active === k ? ' aria-current="page"' : '');
  const tabs = TABS.map((t) => `<a href="${t.href}"${current(t.key)}>${t.label}</a>`).join('\n    ');
  return `<header class="appbar appbar--sticky">
  <a class="appbar-home" href="${HOME_URL}">
    <img src="${DS}/assets/logos/dusk-logo.svg" alt="" width="24" height="24">
    <span>home</span>
  </a>
  <a class="appbar-title" href="/">
    <span class="appbar-name">Digest</span>
    <i class="thread" aria-hidden="true"></i>
  </a>
  <div class="appbar-actions">
    <a class="appbar-icon" href="/settings" aria-label="Settings"${current('settings')}>${SETTINGS_ICON}</a>
  </div>
  <nav class="appbar-tabs" aria-label="Sections">
    ${tabs}
  </nav>
</header>`;
}

const DS_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
const dsCache = new Map<string, Buffer>();

/**
 * Serve ds/ under /ds/<version>/. No session needed: the sign-in page has to be
 * able to load its own styles. Only the file types above, only inside ds/, and
 * only under the current version (anything else is a 404), so the files are
 * safe to cache for a year.
 */
export function registerDsRoutes(app: FastifyInstance): void {
  app.get('/ds/:version/*', async (req, reply) => {
    const { version, '*': rel } = req.params as { version: string; '*': string };
    const type = DS_TYPES[extname(rel).toLowerCase()];
    const file = resolve(DS_DIR, rel);
    if (version !== DS_VERSION || !type || rel.includes('\0') || !file.startsWith(DS_DIR + sep)) {
      return reply.code(404).type('text/plain').send('Not found');
    }
    let body = dsCache.get(file);
    if (!body) {
      try {
        body = readFileSync(file);
      } catch {
        return reply.code(404).type('text/plain').send('Not found');
      }
      dsCache.set(file, body);
    }
    return reply
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .type(type)
      .send(body);
  });
}

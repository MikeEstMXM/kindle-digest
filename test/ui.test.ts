import { describe, it, expect, beforeEach } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeApp, formTokenOf, setPassword, signIn, type SignedIn, type TestApp } from './helpers/app.js';
import { DS, DS_VERSION, DUSK_MEDIA_CSS, joinMeta, signoff } from '../src/web/chrome.js';
import { loginPage, setupPage, signedInPage } from '../src/auth/views.js';
import { issueListPage, issuesIndexPage } from '../src/issues/views.js';
import { layout } from '../src/web/views.js';

/** The motto, read the way the app reads it: from the vendored design system. */
const motto = (): string => {
  const data = JSON.parse(readFileSync('ds/components/sign-off/motto.json', 'utf8')) as {
    current: string;
    mottos: { id: string; text: string }[];
  };
  return data.mottos.find((m) => m.id === data.current)!.text;
};

/** The sign-off, which must be the very last thing in <body>. */
const lastFooter = (html: string): string => {
  const m = /(<footer class="signoff"[\s\S]*?<\/footer>)\s*(?:<\/body>\s*<\/html>)\s*$/.exec(html);
  expect(m, 'the sign-off is last').not.toBeNull();
  return m![1];
};

/** A colour written out: hex, rgb()/hsl(), or a colour word. Colours come from the tokens. */
const NO_COLOUR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|(?<![-\w])(black|white|red|green|blue|gr[ae]y)(?![-\w])/i;

describe('the design system files', () => {
  let t: TestApp;
  beforeEach(() => {
    t = makeApp();
  });

  it('are served without a session, cached for good, with the right types', async () => {
    const css = await t.app.inject(`${DS}/styles.css`);
    expect(css.statusCode).toBe(200);
    expect(css.headers['content-type']).toMatch(/^text\/css/);
    expect(css.headers['cache-control']).toContain('immutable');
    const font = await t.app.inject(`${DS}/fonts/Fraunces-Variable.woff2`);
    expect(font.statusCode).toBe(200);
    expect(font.headers['content-type']).toBe('font/woff2');
    expect((await t.app.inject(`${DS}/components/theme/theme.js`)).headers['content-type']).toMatch(
      /javascript/,
    );
    expect((await t.app.inject(`${DS}/assets/logos/dusk-logo.svg`)).headers['content-type']).toBe(
      'image/svg+xml',
    );
  });

  it('refuse another version, other file types and anything outside ds/', async () => {
    for (const url of [
      '/ds/0000000/styles.css',
      `${DS}/VERSION`,
      `${DS}/components/sign-off/motto.json`,
      `${DS}/../package.json`,
      `${DS}/..%2fpackage.json`,
      `${DS}/nope.css`,
    ]) {
      expect((await t.app.inject(url)).statusCode, url).toBe(404);
    }
    // A URL that is normalised out of /ds/ before routing is just another gated path.
    const out = await t.app.inject(`${DS}/%2e%2e/%2e%2e/package.json`);
    expect(out.statusCode).toBe(302);
    expect(out.body).not.toContain('"name"');
  });

  it('take their version from ds/VERSION', () => {
    expect(readFileSync('ds/VERSION', 'utf8').trim().startsWith(DS_VERSION)).toBe(true);
  });
});

describe('the sign-off', () => {
  it('is the thread, the motto from motto.json and the name, and nothing else', () => {
    const html = signoff();
    expect(html).toContain(`>${motto()}</p>`);
    expect(html).toContain('lang="la"');
    expect(html).toContain('data-app="digest"');
    expect(html).toContain('data-motto="spero"');
    expect(html).toContain('<span>MikeEstMXM</span>');
    // No translation, tooltip or label anywhere in it.
    expect(html).not.toMatch(/\btitle=|aria-label|alt=/i);
    const text = html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    expect(text).toBe(`${motto()} MikeEstMXM`);
  });
});

describe('separator dots', () => {
  it('keep a real "·" inside and escape the parts', () => {
    expect(joinMeta(['a', 'b & c'])).toBe(
      'a <span class="sep-dot">·</span> b &amp; c',
    );
    expect(joinMeta(['a', 'b'], true)).toContain('sep-dot sep-dot--lg');
  });

  it('are not used in the EPUB or the cover: those stay plain text', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    for (const f of [...walk('src/epub'), ...walk('src/cover'), ...walk('src/mail')]) {
      expect(readFileSync(f, 'utf8'), f).not.toContain('sep-dot');
    }
  });
});

describe('the plain pages (sign-in, set-up, signed-in, issues)', () => {
  const token = 'tok';
  const pages: Record<string, string> = {
    login: loginPage({ formToken: token }),
    'login with error': loginPage({ formToken: token, error: 'Wrong.' }),
    setup: setupPage({ formToken: token }),
    'signed in': signedInPage('/'),
    issues: issuesIndexPage(
      [
        {
          slug: 'news',
          folder: 'News',
          count: 2,
          latest: { id: 1, slug: 'news', folder: 'News', issueDate: '2026-11-10', fileName: 'news-2026-11-10.mobi', bytes: 2_000_000 },
        },
      ],
      'csrf',
    ),
    'issue list': issueListPage('News', 'news', [], 'csrf'),
  };

  it.each(Object.entries(pages))('%s runs no script, so it works on the Kindle', (_n, html) => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it.each(Object.entries(pages))('%s ends with the sign-off and links the design system', (_n, html) => {
    expect(lastFooter(html)).toContain(motto());
    expect(html).toContain(`href="${DS}/styles.css"`);
    expect(html).toContain('<meta name="theme-color" content="#faf5ee" media="(prefers-color-scheme: light)">');
    expect(html).toContain('<meta name="theme-color" content="#0a0830" media="(prefers-color-scheme: dark)">');
  });

  it.each(Object.entries(pages))('%s writes no colour of its own (Dusk comes from the tokens)', (_n, html) => {
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)![1].replace(DUSK_MEDIA_CSS, '');
    expect(style).not.toMatch(NO_COLOUR);
  });

  it('give Dusk with no script: the design system\'s dark colours under prefers-color-scheme', () => {
    expect(DUSK_MEDIA_CSS).toMatch(/^@media \(prefers-color-scheme: dark\) \{ :root \{/);
    expect(DUSK_MEDIA_CSS).toContain('--surface:');
    expect(DUSK_MEDIA_CSS).toContain('color-scheme: dark');
    expect(pages.login).toContain(DUSK_MEDIA_CSS);
  });

  it('sign-in and set-up are the splash: the mark, DIGEST and the thread, and no app bar', () => {
    for (const html of [pages.login, pages.setup, pages['signed in']]) {
      expect(html).toContain('class="splash-mark"');
      expect(html).toContain('<h1 class="splash-name">Digest</h1>');
      expect(html).toContain('<hr class="thread thread--centre">');
      expect(html).not.toContain('class="appbar');
    }
  });

  it('put the dots in the issues index', () => {
    expect(pages.issues).toMatch(/Tue 10 Nov 2026 <span class="sep-dot sep-dot--lg">·<\/span> 1\.9 MB/);
  });
});

describe('the dashboard and the other app pages', () => {
  let t: TestApp;
  let s: SignedIn;
  beforeEach(async () => {
    t = makeApp();
    s = await signIn(t);
    const feed = t.ctx.feeds.add('https://a.example/feed', 'The Browser', 'Longreads');
    t.ctx.articles.upsert(feed.id, [
      { guid: 'g1', title: 'Night trains', url: 'https://a.example/1', contentHtml: '<p>x</p>', publishedAt: Date.now() - 3600_000 },
      { guid: 'g2', title: 'Index funds', url: 'https://a.example/2', contentHtml: '<p>x</p>', publishedAt: Date.now() - 7200_000 },
    ]);
  });

  const body = async (url: string): Promise<string> => (await s.get(url)).body;

  it('has the app bar first, with today / feeds / issues and Settings', async () => {
    const html = await body('/');
    const bar = /<header class="appbar appbar--sticky">[\s\S]*?<\/header>/.exec(html)![0];
    expect(html.indexOf('<body')).toBeLessThan(html.indexOf(bar));
    expect(html.slice(html.indexOf('<body'), html.indexOf(bar))).not.toContain('<main');
    expect(bar).toContain('<span class="appbar-name">Digest</span>');
    expect(bar).toContain('href="https://home.g1zoolu.com"');
    expect(bar).toContain('<a href="/" aria-current="page">today</a>');
    expect(bar).toContain('<a href="/feeds">feeds</a>');
    expect(bar).toContain('<a href="/issues">issues</a>');
    expect(bar).toContain('href="/settings" aria-label="Settings"');
    expect(bar).not.toMatch(/MikeEstMXM|dum spiro/);
    expect(html).not.toContain('<header>'); // the old black bar is gone
  });

  it('has an h1 on the dashboard (visually hidden) and on the other pages', async () => {
    expect(await body('/')).toContain('<h1 class="sr-only">Today</h1>');
    expect(await body('/feeds')).toMatch(/<h1>Feeds \(1\)<\/h1>/);
    expect(await body('/settings')).toContain('<h1>Settings</h1>');
  });

  it('marks the current tab on each page', async () => {
    expect(await body('/feeds')).toContain('<a href="/feeds" aria-current="page">feeds</a>');
    const settings = await body('/settings');
    expect(settings).toContain('aria-label="Settings" aria-current="page"');
    expect(settings).not.toMatch(/<a href="\/(feeds)?" aria-current="page">/);
  });

  it('loads theme.js first and blocking, then the design system CSS in order', async () => {
    const html = await body('/');
    const head = html.slice(0, html.indexOf('</head>'));
    const at = (s: string): number => head.indexOf(s);
    expect(at(`<script src="${DS}/components/theme/theme.js"></script>`)).toBeGreaterThan(-1);
    expect(at('theme.js')).toBeLessThan(at('styles.css'));
    expect(at('styles.css')).toBeLessThan(at('thread.css'));
    expect(at('thread.css')).toBeLessThan(at('app-bar.css'));
    expect(at('app-bar.css')).toBeLessThan(at('sign-off.css'));
    expect(at('sign-off.css')).toBeLessThan(at('<style>'));
    expect(head).toContain('content="#faf5ee" media="(prefers-color-scheme: light)"');
    expect(head).toContain('content="#0a0830" media="(prefers-color-scheme: dark)"');
    expect(head).not.toContain('color-scheme: light dark');
  });

  it('ends every page with the sign-off, after the sign-out link', async () => {
    for (const url of ['/', '/feeds', '/settings']) {
      const html = await body(url);
      const foot = lastFooter(html);
      expect(foot).toContain(motto());
      expect(html.indexOf('Sign out')).toBeLessThan(html.indexOf('class="signoff"'));
      // The sign-out button still carries its CSRF field.
      expect(/action="\/logout"[^>]*>\s*<input type="hidden" name="_csrf"/.test(html), url).toBe(true);
    }
  });

  it('writes no hex or rgb() colour in its own CSS', async () => {
    for (const url of ['/', '/feeds', '/settings']) {
      const style = /<style>([\s\S]*?)<\/style>/.exec(await body(url))![1];
      expect(style, url).not.toMatch(NO_COLOUR);
      expect(style, url).not.toMatch(/\bfont:/); // the shorthand would reset Fraunces' soft+wonky setting
      expect(style, url).not.toMatch(/-apple-system|Segoe UI|Roboto/);
    }
  });

  it('shows each article as a checkbox that posts to /toggle, and counts with a dot', async () => {
    const html = await body('/');
    expect(html).toMatch(/<input class="check" type="checkbox" name="included" value="true" checked\s+hx-post="\/toggle" hx-trigger="change" hx-swap="none"/);
    // Nothing is swapped, so keyboard focus stays; a failed request puts the box back (the server never saved the change).
    expect(html).toContain('hx-on::response-error="this.checked = !this.checked"');
    expect(html).toContain('2 of 2 <span class="sep-dot">·</span> last 24h');
    expect(html).toContain('>send now</button>');
    expect(html).toContain('>download</a>');
    expect(html).toContain('>send all</button>');
  });

  it('toggles a row: the checkbox sends included=true when ticked and nothing when not', async () => {
    const html = await body('/');
    const input = /<input class="check"[^>]*?hx-vals='([^']+)'/.exec(html)!;
    const v = JSON.parse(input[1].replace(/&quot;/g, '"')) as Record<string, string>;
    expect(Object.keys(v).sort()).toEqual(['date', 'feedTitle', 'folder', 'itemId', 'title']);
    const fields = { date: v.date, itemId: v.itemId, folder: v.folder, title: v.title, feedTitle: v.feedTitle };
    // Unticked: no `included` field at all.
    const off = await s.post('/toggle', fields);
    expect(off.body).toContain('class="article excluded"');
    expect(off.body).not.toContain('value="true" checked');
    expect(await body('/')).toMatch(/class="article excluded"/);
    // Ticked again.
    const on = await s.post('/toggle', { ...fields, included: 'true' });
    expect(on.body).toContain('class="article"');
    expect(on.body).toContain('value="true" checked');
    expect(await body('/')).not.toMatch(/class="article excluded"/);
  });

  it('keeps the empty-state wording', async () => {
    const empty = makeApp();
    const e = await signIn(empty);
    expect((await e.get('/')).body).toContain('No feeds added yet. Go to <a href="/feeds">Feeds</a> to add your first RSS feed.');
    expect((await e.get('/feeds')).body).toContain('No feeds yet. Add one below.');
  });

  it('has no English near the motto and no translation attributes anywhere in the sign-off', async () => {
    const foot = lastFooter(await body('/'));
    expect(foot).not.toMatch(/\btitle=|aria-label|alt=|while I breathe|as long as/i);
  });
});

describe('layout()', () => {
  it('is only the chrome: bar, main, sign-out, sign-off', () => {
    const html = layout('X', '<p>hello</p>', 'csrf', 'feeds');
    expect(html).toContain('<main><p>hello</p></main>');
    expect(html).toContain('X — Kindle Digest');
    expect(html).toContain("hx-headers='{\"X-CSRF-Token\":\"csrf\"}'");
  });
});

describe('setup page still works', () => {
  it('shows a form that posts the password and its token', async () => {
    const t = makeApp();
    const page = await t.app.inject('/setup');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<form method="post" action="/setup">');
    expect(formTokenOf(page.body)).toBeTruthy();
    await setPassword(t);
    expect((await t.app.inject('/setup')).statusCode).toBe(404);
  });
});

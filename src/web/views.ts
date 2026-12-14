import { escapeHtml } from '../util/html.js';
import { DateTime } from 'luxon';
import type { DeliveryRow } from '../db/repositories.js';
import type { NormalizedArticle } from '../reader/types.js';
import type { EffectiveSettings } from '../app/settings.js';
import type { FolderSendResult } from '../digest/service.js';
import type { Feed, FolderSettings } from '../db/feedRepos.js';
import { MIN_PASSWORD_LENGTH, PASSWORD_PROBLEM_TEXT } from '../auth/password.js';
import {
  DS_STYLESHEETS,
  THEME_COLOR_METAS,
  THEME_SCRIPT,
  appBar,
  joinMeta,
  signoff,
  type NavKey,
} from './chrome.js';

/**
 * Layout only: colours, type and spacing come from the design system's tokens
 * (ds/), which layout() links. No hex or rgb() here (so Dusk just works), and
 * nothing sets Fraunces with the `font:` shorthand (it would reset the soft,
 * wonky setting the tokens give every heading).
 */
const STYLE = `
  * { box-sizing: border-box; }
  body { margin: 0; }
  .appbar { --appbar-max: 54rem; }
  main { max-width: calc(54rem + 2 * var(--space-4)); margin: 0 auto; padding: var(--space-2) var(--space-4) var(--space-8); }
  @media (min-width: 40rem) { main { max-width: calc(54rem + 2 * var(--space-8)); padding-inline: var(--space-8); } }

  h1 { font-family: var(--font-display); font-size: 32px; line-height: 38px; font-weight: 300; margin: var(--space-6) 0 var(--space-4); }
  h2 { font-family: var(--font-display); font-size: 24px; line-height: 30px; font-weight: 400; margin: var(--space-8) 0 var(--space-2); }
  h3 { font-family: var(--font-display); font-size: 24px; line-height: 30px; font-weight: 400; margin: 0; }
  p { margin: var(--space-3) 0; }
  .meta { font-family: var(--font-mono); font-size: 15px; line-height: 20px; color: var(--ink-muted); overflow-wrap: anywhere; }
  .muted { color: var(--ink-muted); }
  code { font-family: var(--font-mono); font-size: 15px; }
  .empty { color: var(--ink-muted); margin: var(--space-8) 0; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }

  /* Actions that read as words: Lekton, accent. Buttons and links look the same. */
  .act { appearance: none; background: none; border: 0; padding: 12px 0; margin: 0; font-family: var(--font-mono); font-size: 15px; line-height: 20px; color: var(--accent); text-decoration: none; cursor: pointer; }
  .act:hover { color: var(--ink); }
  .act-row { display: flex; flex-wrap: wrap; gap: 0 var(--space-6); }

  /* Real buttons: filled accent, 44px, radius-sm. */
  .btn { appearance: none; min-height: 44px; padding: 0 var(--space-4); border: 1px solid var(--accent-fill); border-radius: var(--radius-sm); background: var(--accent-fill); color: var(--on-accent); font-family: var(--font-sans); font-size: 16px; line-height: 24px; cursor: pointer; transition: opacity var(--duration-fast) var(--ease-out); }
  .btn:hover { opacity: 0.85; }
  .btn--quiet { background: transparent; color: var(--ink); border-color: var(--ink-muted); }
  .btn--danger { background: transparent; color: var(--negative); border-color: var(--negative); }
  .btn--sm { min-height: 36px; padding: 0 var(--space-3); font-size: 14px; line-height: 20px; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  /* Fields */
  label.field { display: block; margin: var(--space-4) 0; }
  label.field > span { overflow-wrap: anywhere; display: block; font-size: 14px; line-height: 20px; font-weight: 500; margin-bottom: var(--space-1); }
  input:not(.check), select { width: 100%; min-height: 44px; padding: var(--space-2) var(--space-3); border: 1px solid var(--ink-muted); border-radius: var(--radius-sm); background: var(--surface-raised); color: var(--ink); font-family: var(--font-sans); font-size: 16px; line-height: 24px; }
  input[type=date] { font-family: var(--font-mono); }
  .inline { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; max-width: 100%; }
  .inline input:not(.check), .inline select { width: auto; min-width: 0; max-width: 100%; min-height: 36px; padding: var(--space-1) var(--space-2); font-size: 14px; line-height: 20px; }
  .check { appearance: none; flex: none; position: relative; width: 22px; height: 22px; margin: 1px 0 0; border: 1.5px solid var(--ink-muted); border-radius: var(--radius-sm); background: transparent; cursor: pointer; }
  .check:checked { background: var(--accent-fill); border-color: var(--accent-fill); }
  .check:checked::after { content: ''; position: absolute; left: 6px; top: 2px; width: 6px; height: 11px; border: solid var(--on-accent); border-width: 0 2px 2px 0; transform: rotate(45deg); }

  /* Notes, results and states: a rule at the left and words; colour is never the only cue. */
  .notice, .result { padding: var(--space-3) var(--space-4); margin: var(--space-4) 0; border-left: 2px solid var(--accent); background: var(--surface-raised); }
  .result { padding: var(--space-2) var(--space-4); margin: var(--space-2) 0; border-left-color: var(--ink-muted); }
  .result.sent { border-left-color: var(--positive); }
  .result.error { border-left-color: var(--negative); }
  .state { display: inline-block; min-width: 76px; padding: 0 var(--space-2); border: 1px solid; border-radius: var(--radius-sm); text-align: center; font-family: var(--font-mono); font-size: 13px; line-height: 18px; color: var(--ink-muted); }
  .state.published, .state.sent { color: var(--positive); }
  .state.failed { color: var(--negative); }
  .delivery-err { color: var(--negative); font-family: var(--font-mono); font-size: 13px; line-height: 18px; margin-top: var(--space-1); white-space: pre-wrap; word-break: break-word; }

  /* A hairline list of sections */
  .folders { margin-top: var(--space-4); }
  .folder { padding: var(--space-4) 0; }
  .folder + .folder, .deliveries + .folders { border-top: 1px solid var(--border); }
  .folder-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 0 var(--space-4); }
  .folder-name { text-transform: lowercase; min-width: 0; overflow-wrap: anywhere; }
  .folder-head .meta { margin: 0; }
  .folder details { margin-top: var(--space-1); }
  .folder summary { display: flex; align-items: center; gap: var(--space-2); cursor: pointer; padding: var(--space-2) 0; list-style: none; }
  .folder summary::before { content: ''; flex: none; width: 6px; height: 6px; border: solid var(--ink-muted); border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); transition: transform var(--duration-fast) var(--ease-out); }
  .folder details[open] > summary::before { transform: rotate(45deg); }
  .folder summary::-webkit-details-marker { display: none; }
  .folder summary:hover { color: var(--ink); }
  .article { display: flex; align-items: flex-start; gap: var(--space-3); min-height: 44px; padding: var(--space-3) 0; cursor: pointer; }
  .article + .article { border-top: 1px solid var(--border); }
  .article-text { flex: 1; min-width: 0; }
  .article .title { display: block; overflow-wrap: anywhere; }
  .article .sub { display: block; }
  .article.excluded .title, .article:has(.check:not(:checked)) .title { color: var(--ink-muted); }
  .article:has(.htmx-request) { opacity: 0.6; }
  .send-date { margin-top: var(--space-2); padding-top: var(--space-2); border-top: 1px solid var(--border); }
  .send-date .meta { margin-right: var(--space-1); }

  .toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0 var(--space-4); margin-top: var(--space-2); }
  .toolbar form { display: flex; gap: var(--space-3); align-items: center; }
  .toolbar input[type=date] { width: auto; min-height: 36px; padding: var(--space-1) var(--space-2); font-size: 15px; }

  .deliveries { margin: var(--space-2) 0 var(--space-6); }
  .deliveries h2 { margin-top: var(--space-4); }
  .delivery-row { padding: var(--space-2) 0; }
  .delivery-row + .delivery-row { border-top: 1px solid var(--border); }
  .delivery-row { overflow-wrap: anywhere; }
  .delivery-row strong { font-weight: 500; margin: 0 var(--space-1); }

  /* Feeds */
  .folder-tools { display: flex; flex-wrap: wrap; gap: var(--space-3) var(--space-6); margin: var(--space-3) 0 var(--space-2); }
  .tool-label { overflow-wrap: anywhere; font-family: var(--font-mono); font-size: 13px; line-height: 16px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-muted); margin-bottom: var(--space-1); }
  .feed-row { display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-4); align-items: center; padding: var(--space-3) 0; }
  .feed-row + .feed-row { border-top: 1px solid var(--border); }
  .feed-row .info { flex: 1 1 16rem; min-width: 0; }
  .feed-row > form, .folder-tools > div { min-width: 0; max-width: 100%; }
  .feed-title { font-weight: 500; overflow-wrap: anywhere; }
  .feed-url { word-break: break-all; }
  .feed-status { display: block; }
  .feed-status.error { color: var(--negative); }
  .feeds-head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-4); }
  .pair { display: grid; grid-template-columns: 1fr; gap: 0 var(--space-8); margin-top: var(--space-8); }
  @media (min-width: 40rem) { .pair { grid-template-columns: 1fr 1fr; } }
  .pair section { padding-top: var(--space-4); border-top: 1px solid var(--border); }

  .page-links { display: flex; justify-content: center; margin: 0; padding: var(--space-4) 0 0; }
  .page-links form { margin: 0; }
  .page-links .act { text-transform: lowercase; }
`;

/**
 * Put the CSRF token into every state-changing form, in one place, so a form
 * added to a view later is covered without anyone remembering. Plain forms get
 * a hidden field; multipart forms (whose body is not parsed before the check)
 * carry it in the action URL instead. htmx requests get it from hx-headers on
 * <body>. A form that somehow misses out fails closed (403), never open.
 */
export function withCsrf(html: string, csrf: string): string {
  const token = escapeHtml(csrf);
  return html.replace(/<form\b[^>]*>/gi, (tag) => {
    if (!/\bmethod\s*=\s*"post"/i.test(tag)) return tag;
    if (/multipart\/form-data/i.test(tag)) {
      return tag.replace(/\baction="([^"]*)"/i, (_m, action: string) => {
        const sep = action.includes('?') ? '&' : '?';
        return `action="${action}${sep}_csrf=${encodeURIComponent(csrf)}"`;
      });
    }
    return `${tag}<input type="hidden" name="_csrf" value="${token}" />`;
  });
}

export function layout(title: string, body: string, csrf: string, nav?: NavKey): string {
  const html = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
${THEME_SCRIPT}
${THEME_COLOR_METAS}
<title>${escapeHtml(title)} — Kindle Digest</title>
${DS_STYLESHEETS}<style>${STYLE}</style>
<script src="/vendor/htmx.min.js"></script>
</head><body hx-headers='{"X-CSRF-Token":"${escapeHtml(csrf)}"}'>
${appBar(nav)}
<main>${body}</main>
<nav class="page-links" aria-label="Account">
  <form method="post" action="/logout"><button class="act" type="submit">Sign out</button></form>
</nav>
${signoff()}
</body></html>`;
  return withCsrf(html, csrf);
}

export function noFeedsPrompt(error?: string): string {
  const msg = error
    ? `<div class="notice">${escapeHtml(error)}</div>`
    : `<p class="empty">No feeds added yet. Go to <a href="/feeds">Feeds</a> to add your first RSS feed.</p>`;
  return msg;
}

export interface RowFields {
  itemId: string;
  title: string;
  feedTitle: string;
}

/**
 * One article: a label around a checkbox. Ticking it posts to /toggle (the
 * checkbox sends `included=true` when ticked and nothing when not), and nothing
 * is swapped: the box is already in its new state, so the row keeps the focus
 * it has, and a failed request puts the box back. The server's reply (this same
 * row) is only used by the tests and by a script-less caller.
 */
function renderRow(date: string, folder: string, f: RowFields, included: boolean): string {
  const cls = included ? 'article' : 'article excluded';
  const vals = { date, itemId: f.itemId, folder, title: f.title, feedTitle: f.feedTitle };
  return `<label class="${cls}" id="art-${escapeHtml(f.itemId)}">
    <input class="check" type="checkbox" name="included" value="true"${included ? ' checked' : ''}
      hx-post="/toggle" hx-trigger="change" hx-swap="none"
      hx-vals='${escapeHtml(JSON.stringify(vals))}'
      hx-on::response-error="this.checked = !this.checked" hx-on::send-error="this.checked = !this.checked">
    <span class="article-text">
      <span class="title">${escapeHtml(f.title)}</span>
      <span class="sub meta">${escapeHtml(f.feedTitle)}</span>
    </span>
  </label>`;
}

export function articleRowFragment(
  date: string,
  folder: string,
  f: RowFields,
  included: boolean,
): string {
  return renderRow(date, folder, f, included);
}

export interface DashboardFolder {
  folder: string;
  cadence: 'daily' | 'weekly';
  articles: { article: NormalizedArticle; included: boolean }[];
}

export function dashboard(date: string, folders: DashboardFolder[]): string {
  if (folders.length === 0) {
    return `<p class="empty">No unread articles right now. <a href="/feeds/refresh">Refresh feeds</a> or add more in <a href="/feeds">Feeds</a>.</p>`;
  }
  const sections = folders
    .map((f, n) => {
      const includedCount = f.articles.filter((x) => x.included).length;
      const rows = f.articles
        .map((x) =>
          renderRow(
            date,
            f.folder,
            { itemId: x.article.itemId, title: x.article.title, feedTitle: x.article.feedTitle },
            x.included,
          ),
        )
        .join('\n');
      const windowLabel = f.cadence === 'weekly' ? 'last 7 days' : 'last 24h';
      const excludedCount = f.articles.length - includedCount;
      const summaryLabel = joinMeta([
        `${f.articles.length} article${f.articles.length === 1 ? '' : 's'}`,
        ...(excludedCount ? [`${excludedCount} excluded`] : []),
      ]);
      const folderUrl = encodeURIComponent(f.folder);
      return `<section class="folder">
      <div class="folder-head">
        <h3 class="folder-name">${escapeHtml(f.folder)}</h3>
        <p class="meta">${joinMeta([`${includedCount} of ${f.articles.length}`, windowLabel])}</p>
      </div>
      <div class="act-row">
        <button class="act" type="button" hx-post="/send/${folderUrl}" hx-vals='{"date":"${escapeHtml(date)}"}' hx-target="#send-result" hx-swap="innerHTML">send now</button>
        <a class="act" href="/download/${folderUrl}?date=${escapeHtml(date)}">download</a>
      </div>
      <details${n === 0 ? ' open' : ''}>
        <summary class="meta">${summaryLabel}</summary>
        ${rows}
        <form class="send-date inline" hx-post="/send/${folderUrl}" hx-target="#send-result" hx-swap="innerHTML">
          <span class="meta">send another date</span>
          <input type="date" name="date" value="${escapeHtml(date)}" aria-label="Date to send" required />
          <button type="submit" class="btn btn--quiet btn--sm">Send date</button>
        </form>
      </details>
    </section>`;
    })
    .join('\n');

  return `<h1 class="sr-only">Today</h1>
    <div class="toolbar">
      <form method="get" action="/">
        <input type="date" name="date" value="${escapeHtml(date)}" aria-label="Date to view" />
        <button type="submit" class="act">show</button>
      </form>
      <div class="act-row">
        <a class="act" href="/download-all?date=${escapeHtml(date)}">download all</a>
        <button class="act" type="button" hx-post="/send-all" hx-vals='{"date":"${escapeHtml(date)}"}' hx-target="#send-result" hx-swap="innerHTML">send all</button>
      </div>
    </div>
    <div id="send-result"></div>
    <div class="folders">${sections}</div>`;
}

/**
 * Recent delivery outcomes, newest first. This is where a failed conversion (or
 * a failed send) shows up — the outbox row is the record, not an email.
 */
export function deliveryPanel(rows: DeliveryRow[], timezone: string): string {
  if (rows.length === 0) return '';
  const items = rows
    .map((r) => {
      const when = DateTime.fromMillis(r.updated_at).setZone(timezone).toFormat('d LLL HH:mm');
      const err =
        r.state === 'failed' || r.last_error
          ? `<div class="delivery-err">${escapeHtml((r.last_error ?? '').slice(0, 400))}</div>`
          : '';
      const retry = r.state !== 'failed' && r.last_error ? [`retry ${r.attempts}`] : [];
      return `<div class="delivery-row"><span class="state ${escapeHtml(r.state)}">${escapeHtml(r.state)}</span>
        <strong>${escapeHtml(r.folder)}</strong>
        <span class="meta">${joinMeta([r.digest_date, when, ...retry])}</span>${err}</div>`;
    })
    .join('\n');
  return `<section class="deliveries"><h2>Recent deliveries</h2>${items}</section>`;
}

export function sendResults(results: FolderSendResult[]): string {
  return results
    .map((r) => {
      const msg =
        r.status === 'queued'
          ? `${r.message ?? 'Queued'} — building and delivering in the background.`
          : r.status === 'sent'
            ? `Sent ${r.articleCount} article(s).`
            : r.status === 'skipped'
              ? r.message ?? 'Skipped.'
              : `Error: ${r.message ?? 'unknown'}`;
      return `<div class="result ${r.status}"><strong>${escapeHtml(r.folder)}:</strong> ${escapeHtml(msg)}</div>`;
    })
    .join('\n');
}

const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function feedsPage(feeds: Feed[], folderSettingsMap: Map<string, FolderSettings>): string {
  const byFolder = new Map<string, Feed[]>();
  for (const f of feeds) {
    if (!byFolder.has(f.folder)) byFolder.set(f.folder, []);
    byFolder.get(f.folder)!.push(f);
  }

  // Sorted folder list used by datalist and move-feed selects.
  const knownFolders = [...byFolder.keys()].sort((a, b) => a.localeCompare(b));

  const folderSections = [...byFolder.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, folderFeeds]) => {
      const fs: FolderSettings = folderSettingsMap.get(folder) ?? {
        folder,
        cadence: 'daily',
        deliveryDay: 0,
        coverTemplate: null,
        coverTheme: 'dark',
      };

      const renameForm = `<form class="inline" method="post" action="/feeds/${encodeURIComponent(folder)}/rename">
        <input name="newName" type="text" value="${escapeHtml(folder)}" aria-label="Folder name" required />
        <button type="submit" class="btn btn--quiet btn--sm">Rename</button>
      </form>`;

      const cadenceForm = `<form class="inline" method="post" action="/feeds/${encodeURIComponent(folder)}/cadence">
        <select name="cadence" aria-label="Cadence" onchange="this.form.querySelector('.day-sel').style.display=this.value==='weekly'?'':'none'">
          <option value="daily"${fs.cadence === 'daily' ? ' selected' : ''}>Daily</option>
          <option value="weekly"${fs.cadence === 'weekly' ? ' selected' : ''}>Weekly</option>
        </select>
        <select name="deliveryDay" class="day-sel" aria-label="Delivery day" style="${fs.cadence !== 'weekly' ? 'display:none' : ''}">
          ${DOW_NAMES.map((d, i) => `<option value="${i}"${fs.deliveryDay === i ? ' selected' : ''}>${escapeHtml(d)}</option>`).join('')}
        </select>
        <button type="submit" class="btn btn--quiet btn--sm">Save</button>
      </form>`;

      const coverForm = `<form class="inline" method="post" action="/feeds/${encodeURIComponent(folder)}/cover">
        <select name="coverTemplate" aria-label="Cover style">
          <option value=""${fs.coverTemplate === null ? ' selected' : ''}>Auto style</option>
          <option value="broadsheet"${fs.coverTemplate === 'broadsheet' ? ' selected' : ''}>Broadsheet</option>
          <option value="the-drop"${fs.coverTemplate === 'the-drop' ? ' selected' : ''}>The Drop</option>
          <option value="the-review"${fs.coverTemplate === 'the-review' ? ' selected' : ''}>The Review</option>
          <option value="the-signal"${fs.coverTemplate === 'the-signal' ? ' selected' : ''}>The Signal</option>
        </select>
        <select name="coverTheme" aria-label="Cover theme">
          <option value="dark"${fs.coverTheme === 'dark' ? ' selected' : ''}>Dark</option>
          <option value="light"${fs.coverTheme === 'light' ? ' selected' : ''}>Light</option>
        </select>
        <button type="submit" class="btn btn--quiet btn--sm">Save cover</button>
      </form>`;

      const otherFolders = knownFolders.filter((fn) => fn !== folder);
      const folderOptHtml = otherFolders
        .map((fn) => `<option value="${escapeHtml(fn)}">${escapeHtml(fn)}</option>`)
        .join('');

      const rows = folderFeeds
        .map((f) => {
          const status = f.lastError
            ? `<span class="feed-status meta error">Error: ${escapeHtml(f.lastError)}</span>`
            : f.lastFetchedAt
              ? `<span class="feed-status meta">Last fetched ${new Date(f.lastFetchedAt).toLocaleString()}</span>`
              : `<span class="feed-status meta">Not yet fetched</span>`;
          const nfId = `new-folder-${f.id}`;
          const selId = `move-sel-${f.id}`;
          const moveForm = `<form class="inline" method="post" action="/feeds/${f.id}/move">
              <select id="${selId}" name="folder" aria-label="Move to folder"
                onchange="var i=document.getElementById('${escapeHtml(nfId)}');i.style.display=this.value==='__new__'?'':'none';if(this.value!=='__new__')i.removeAttribute('required');else i.setAttribute('required','required')">
                ${folderOptHtml}
                <option value="__new__">New folder…</option>
              </select>
              <input id="${escapeHtml(nfId)}" name="folder" type="text" placeholder="Folder name" aria-label="New folder name"
                style="display:none"
                oninput="document.getElementById('${selId}').removeAttribute('name')" />
              <button type="submit" class="btn btn--quiet btn--sm">Move</button>
            </form>`;
          return `<div class="feed-row">
            <div class="info">
              <div class="feed-title">${escapeHtml(f.title || f.url)}</div>
              <div class="feed-url meta">${escapeHtml(f.url)}</div>
              ${status}
            </div>
            ${moveForm}
            <form method="post" action="/feeds/${f.id}/delete">
              <button class="btn btn--danger btn--sm" type="submit" onclick="return confirm('Delete this feed and its articles?')">Delete</button>
            </form>
          </div>`;
        })
        .join('\n');
      return `<section class="folder">
        <h3 class="folder-name">${escapeHtml(folder)}</h3>
        <div class="folder-tools">
          <div><div class="tool-label">Rename</div>${renameForm}</div>
          <div><div class="tool-label">Schedule</div>${cadenceForm}</div>
          <div><div class="tool-label">Cover</div>${coverForm}</div>
        </div>
        ${rows}
      </section>`;
    })
    .join('\n');

  const emptyMsg = feeds.length === 0 ? `<p class="empty">No feeds yet. Add one below.</p>` : '';

  // knownFolders is declared above, before folderSections.
  const folderOptions = knownFolders.map((f) => `<option value="${escapeHtml(f)}">`).join('');

  return `<div class="feeds-head">
    <h1>Feeds (${feeds.length})</h1>
    <form method="post" action="/feeds/refresh">
      <button type="submit" class="btn btn--quiet btn--sm">Refresh all</button>
    </form>
  </div>
  ${emptyMsg}
  <div class="folders">${folderSections}</div>
  <datalist id="folders">${folderOptions}</datalist>
  <div class="pair">
    <section>
      <h2>Add feed</h2>
      <form method="post" action="/feeds/add">
        <label class="field"><span>Feed URL (RSS or Atom)</span>
          <input name="url" type="url" placeholder="https://example.com/feed.xml" required /></label>
        <label class="field"><span>Folder</span>
          <input name="folder" list="folders" placeholder="Tech" value="Uncategorized" /></label>
        <button type="submit" class="btn">Add feed</button>
      </form>
    </section>
    <section>
      <h2>Import OPML</h2>
      <p class="muted">Export your subscriptions from any feed reader (Inoreader, Feedly, etc.) and upload the .opml file. Folders are preserved.</p>
      <form method="post" action="/feeds/import" enctype="multipart/form-data">
        <label class="field"><span>OPML file</span>
          <input name="opml" type="file" accept=".opml,.xml" required /></label>
        <button type="submit" class="btn">Import</button>
      </form>
    </section>
  </div>`;
}

/** What the Settings page says after a password-change attempt (?pw=...). */
const PASSWORD_NOTICES: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: 'Password changed. Other signed-in devices were signed out.' },
  wrong: { ok: false, text: 'The current password was wrong.' },
  limited: { ok: false, text: 'Too many failed attempts. Try again in a few minutes.' },
  ...Object.fromEntries(
    Object.entries(PASSWORD_PROBLEM_TEXT).map(([code, text]) => [code, { ok: false, text }]),
  ),
};

export function settingsPage(
  s: EffectiveSettings,
  timezones: string[],
  passwordNotice?: string,
): string {
  const pw = passwordNotice ? PASSWORD_NOTICES[passwordNotice] : undefined;
  const tzOptions = timezones
    .map(
      (tz) => `<option value="${escapeHtml(tz)}"${tz === s.timezone ? ' selected' : ''}>${escapeHtml(tz)}</option>`,
    )
    .join('');
  return `<h1>Settings</h1>
  <form method="post" action="/settings">
    <label class="field"><span>Delivery mode</span>
      <select name="deliveryMode">
        <option value="download"${s.deliveryMode === 'download' ? ' selected' : ''}>Download — publish a periodical to the Issues page to download on the Kindle (no email)</option>
        <option value="email"${s.deliveryMode === 'email' ? ' selected' : ''}>Email — send the EPUB to your @kindle.com address (issues will not stack)</option>
      </select></label>
    <p class="muted">Download mode never uses the SMTP settings below. Sign in on the Kindle's
      browser and open <a href="/issues">Issues</a> to download them.</p>
    <div class="notice"><strong>Email mode only: Kindle whitelist required.</strong> Add your SMTP <em>from</em> address
      (<code>${escapeHtml(s.smtp.from ?? 'not set')}</code>) to Amazon's
      <em>Approved Personal Document E-mail List</em>, or deliveries are silently dropped.</div>
    <label class="field"><span>Kindle email (@kindle.com)</span>
      <input name="kindleEmail" type="email" value="${escapeHtml(s.kindleEmail ?? '')}" placeholder="you@kindle.com" /></label>
    <label class="field"><span>Delivery time (HH:mm, 24h)</span>
      <input name="deliveryTime" value="${escapeHtml(s.deliveryTime)}" placeholder="06:30" /></label>
    <label class="field"><span>Timezone</span><select name="timezone">${tzOptions}</select></label>
    <h2>SMTP</h2>
    <label class="field"><span>Host</span><input name="smtpHost" value="${escapeHtml(s.smtp.host ?? '')}" /></label>
    <label class="field"><span>Port</span><input name="smtpPort" value="${escapeHtml(String(s.smtp.port ?? 587))}" /></label>
    <label class="field"><span>Secure (TLS)</span>
      <select name="smtpSecure"><option value="false"${!s.smtp.secure ? ' selected' : ''}>false (STARTTLS)</option>
      <option value="true"${s.smtp.secure ? ' selected' : ''}>true</option></select></label>
    <label class="field"><span>Username</span><input name="smtpUser" value="${escapeHtml(s.smtp.user ?? '')}" /></label>
    <label class="field"><span>Password</span><input name="smtpPass" type="password" value="${escapeHtml(s.smtp.pass ?? '')}" /></label>
    <label class="field"><span>From address (must be Amazon-whitelisted)</span>
      <input name="smtpFrom" type="email" value="${escapeHtml(s.smtp.from ?? '')}" /></label>
    <p><button type="submit" class="btn">Save settings</button></p>
  </form>
  <h2 id="password">Change password</h2>
  ${pw ? `<div class="notice">${escapeHtml(pw.text)}</div>` : ''}
  <form method="post" action="/settings/password">
    <label class="field"><span>Current password</span>
      <input name="current" type="password" autocomplete="current-password" required /></label>
    <label class="field"><span>New password (at least ${MIN_PASSWORD_LENGTH} characters)</span>
      <input name="password" type="password" autocomplete="new-password" required /></label>
    <label class="field"><span>New password again</span>
      <input name="confirm" type="password" autocomplete="new-password" required /></label>
    <p><button type="submit" class="btn">Change password</button></p>
  </form>`;
}

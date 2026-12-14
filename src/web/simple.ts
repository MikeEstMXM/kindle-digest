import { escapeHtml } from '../util/html.js';
import { DS, DS_STYLESHEETS, DUSK_MEDIA_CSS, THEME_COLOR_METAS, signoff } from './chrome.js';

/**
 * Plain pages for the places a Kindle's basic browser has to work: sign-in,
 * first-time setup and the issue archive. No JavaScript, no flexbox in our own
 * rules, just big type and big tap targets that an e-ink browser renders the
 * same as a desktop one.
 *
 * The cohesion look is layered on top, so an old browser simply ignores it:
 *  - every rule that uses a design-system token follows a plain version of the
 *    same property. A browser without CSS variables drops the token line and
 *    keeps the plain one (Georgia, its own black on white, thick borders); a
 *    modern browser takes the token line.
 *  - no colour is written out here. An old browser uses its own black on white;
 *    a modern one gets Day or, following the device, Dusk (DUSK_MEDIA_CSS,
 *    which needs no script).
 *  - the separator dot and the thread: the design system draws them with
 *    variables, so without variables the dot stays the plain "·" character
 *    (the system hides it only where variables work) and the thread is a 2px
 *    line in the text colour.
 */

const STYLE = `
  body { font-family: Georgia, serif; font-family: var(--font-sans); font-size: 22px; line-height: 1.4; margin: 0 auto; padding: 12px 16px; max-width: 40rem; }
  h1, h2 { font-family: Georgia, serif; font-family: var(--font-display); font-weight: 400; }
  h1 { font-size: 30px; margin: 8px 0 14px; }
  h2 { font-size: 26px; margin: 24px 0 8px; }
  p { margin: 12px 0; }
  a { color: inherit; color: var(--accent); }
  label { display: block; font-weight: bold; margin: 18px 0 6px; }
  input[type=text], input[type=password] { width: 100%; box-sizing: border-box; font-family: inherit; font-size: 24px; padding: 12px; border: 2px solid; border-color: var(--ink-muted); border-radius: var(--radius-sm); background: var(--surface-raised); color: var(--ink); }
  input[type=checkbox] { width: 28px; height: 28px; vertical-align: middle; margin: 0 8px 0 0; accent-color: var(--accent-fill); }
  input[type=checkbox] { -webkit-appearance: var(--none, none); appearance: var(--none, none); position: relative; box-sizing: border-box; border: var(--none, 2px solid var(--ink-muted)); border-radius: var(--radius-sm); background: var(--none, transparent); cursor: pointer; }
  input[type=checkbox]:checked { background: var(--accent-fill); border-color: var(--accent-fill); }
  input[type=checkbox]:checked::after { content: var(--none, ''); position: absolute; left: 8px; top: 3px; width: 7px; height: 14px; border: var(--none, solid var(--on-accent)); border-width: 0 3px 3px 0; transform: rotate(45deg); }
  label.check { font-weight: normal; margin: 18px 0; }
  button, a.big { display: block; width: 100%; box-sizing: border-box; font-family: inherit; font-size: 26px; padding: 18px 12px; margin: 12px 0; border: 3px solid; border-color: var(--ink); border-radius: var(--radius-sm); background: transparent; color: inherit; color: var(--ink); text-align: center; text-decoration: none; cursor: pointer; }
  button[type=submit] { background: var(--accent-fill); border-color: var(--accent-fill); color: var(--on-accent); }
  a.small, button.small { display: inline-block; width: auto; font-size: 20px; padding: 10px 14px; margin: 4px 8px 4px 0; border-width: 2px; }
  button.small[type=submit] { background: transparent; border-color: var(--ink); color: var(--ink); }
  input:focus-visible, button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .bar { border-bottom: 2px solid; border-color: var(--border); padding-bottom: 8px; margin-bottom: 8px; }
  .bar form { display: inline; }
  .msg { border: 3px solid; border-color: var(--ink); border-radius: var(--radius-sm); padding: 12px; margin: 12px 0; font-weight: bold; }
  .muted { font-size: 18px; color: var(--ink-muted); }
  table.issue { width: 100%; border-collapse: collapse; border-top: 1px solid; border-color: var(--border); margin-top: 8px; }
  table.issue td { vertical-align: top; padding: 8px 8px 8px 0; }
  td.thumb { width: 64px; }
  td.thumb img { width: 60px; height: auto; border: 1px solid; border-color: var(--border); }
  .when { font-size: 24px; font-weight: bold; }
  .splash { text-align: center; padding-top: 32px; }
  .splash-mark { display: block; margin: 0 auto 16px; width: 64px; height: 64px; }
  .splash h1.splash-name { font-family: Georgia, serif; font-family: var(--font-mono); font-size: 20px; line-height: 28px; letter-spacing: 0.3em; padding-left: 0.3em; text-transform: uppercase; margin: 0 0 8px; }
  .splash > .thread { margin: 0 auto 24px; }
  .splash form, .splash p.lead, .splash .msg { text-align: left; }
  .signoff-fig { display: inline-block; vertical-align: middle; margin-right: 8px; margin-right: var(--none, 0); }
  .sep-dot { width: auto; height: auto; margin: 0 0.4em; border-radius: 0; background: none; color: inherit; font-size: inherit; line-height: inherit; }
  .sep-dot { width: var(--sep-dot-size); height: var(--sep-dot-size); border-radius: var(--radius-full); background: var(--accent); color: var(--none, transparent); font-size: var(--none, 0); line-height: var(--none, 0); }
  .thread { color: inherit; background: currentColor; background: var(--gradient-dusk); }
`;

export interface SimplePageOptions {
  /** Extra markup for <head> (the signed-in page's meta refresh). */
  head?: string;
}

export function simplePage(title: string, body: string, opts: SimplePageOptions = {}): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${THEME_COLOR_METAS}
${opts.head ?? ''}<title>${escapeHtml(title)} — Kindle Digest</title>
${DS_STYLESHEETS}<style>${STYLE}${DUSK_MEDIA_CSS}</style></head>
<body>${body}
${signoff()}</body></html>`;
}

/**
 * The centred column the sign-in, set-up and signed-in pages share: the dusk
 * mark, DIGEST in spaced capitals over its thread, then whatever the page needs.
 * No app bar: there is nowhere to go yet.
 */
export function splash(inner: string): string {
  return `<main class="splash">
<img class="splash-mark" src="${DS}/assets/logos/dusk-logo.svg" alt="" width="64" height="64">
<h1 class="splash-name">Digest</h1>
<hr class="thread thread--centre">
${inner}
</main>`;
}

/** The top bar of the archive pages: where to go, and how to sign out. */
export function simpleBar(csrf: string): string {
  return `<div class="bar">
<a class="big small" href="/issues">Issues</a><a class="big small" href="/">Dashboard</a>
<form method="post" action="/logout"><input type="hidden" name="_csrf" value="${escapeHtml(csrf)}"><button class="small" type="submit">Sign out</button></form>
</div>`;
}

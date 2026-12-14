#!/usr/bin/env python3
"""Look at the web UI in a real browser: the cohesion spec's check list, plus screenshots.

Not part of `npm test` (needs Playwright and a running sample server). Start the sample server (see
README, "Looking at the UI"), then:

    uv run --with playwright python scripts/layout_check.py [--base http://127.0.0.1:3919] [--out shots]

(Set CHROME_PATH to use an installed Chrome if the Playwright browser download does not match.)

For every page at 390 and 1440 wide, in Day and Dusk, it checks: no sideways scroll, the name centred over
its thread, bar tap targets of at least 44px, the sign-off last, MIKEESTMXM one word, nothing but the motto
and the name in the sign-off, no title/aria-label on the sign-off, Fraunces titles with the soft+wonky
setting, Lekton meta, Figtree body, no green anywhere, every request answered, no console errors. It then
signs in with JavaScript switched off, and looks at the sign-in page the way an old browser without CSS
variables, flex or dark mode would (every declaration using those is stripped before the page sees it).
Exit status is 1 if any check fails.
"""
import json
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PASSWORD = "sample-password-123"
SIZES = {"390": (390, 844), "1440": (1440, 900)}
DUSK_SURFACE = "rgb(10, 8, 48)"

_motto = json.load(open(os.path.join(REPO, "ds", "components", "sign-off", "motto.json")))
MOTTO = [m for m in _motto["mottos"] if m["id"] == _motto["current"]][0]["text"]

# page name -> (path, has app bar, which tab is current)
PAGES = {
    "dashboard": ("/", True, "today"),
    "feeds": ("/feeds", True, "feeds"),
    "settings": ("/settings", True, None),
    "issues": ("/issues", False, None),
    "issues-folder": ("/issues/longreads", False, None),
}

CHECKS_JS = r"""(hasBar) => {
  const q = (s, r = document) => r.querySelector(s);
  const box = (el) => { const b = el.getBoundingClientRect(); return {x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, bottom: b.bottom}; };
  const vw = document.documentElement.clientWidth;
  const foot = q('footer.signoff');
  const visibleAfter = [...document.body.querySelectorAll('*')].filter(e => !foot.contains(e) && e !== foot && box(e).bottom > box(foot).bottom + 0.5 && getComputedStyle(e).position !== 'absolute');
  const sig = q('.signoff-sig span');
  const out = {
    theme: document.documentElement.getAttribute('data-theme'),
    scrollWidth: document.documentElement.scrollWidth, vw,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    lastIsSignoff: [...document.body.children].filter(e => e.tagName !== 'SCRIPT').pop() === foot, nothingAfter: visibleAfter.length === 0,
    footText: foot.innerText.replace(/\s+/g, ' ').trim(),
    sigText: sig.innerText, sigWords: sig.innerText.trim().split(/\s+/).length,
    footTitleAttrs: [...foot.querySelectorAll('*')].concat([foot]).filter(e => e.hasAttribute('title') || e.hasAttribute('aria-label')).length,
    mottoLang: q('.signoff-motto').getAttribute('lang'), mottoId: q('.signoff-motto').getAttribute('data-motto'), footApp: foot.getAttribute('data-app'),
    bodyFont: getComputedStyle(document.body).fontFamily,
    h: [...document.querySelectorAll('h1, h2, h3')].map(h => ({tag: h.tagName, cls: h.className, font: getComputedStyle(h).fontFamily, v: getComputedStyle(h).fontVariationSettings})),
    metaFont: q('.meta') ? getComputedStyle(q('.meta')).fontFamily : null,
    fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/"/g, '')),
    sepDots: document.querySelectorAll('.sep-dot').length,
    sepDotText: [...document.querySelectorAll('.sep-dot')].every(e => e.textContent === '·'),
    hasAppbar: !!q('.appbar'), scripts: [...document.scripts].map(s => s.src.replace(location.origin, '') || 'inline'),
  };
  const green = [];
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'borderLeftColor', 'outlineColor']) {
      const m = cs[prop].match(/rgba?\((\d+), (\d+), (\d+)/);
      if (m) { const [r, g, b] = [+m[1], +m[2], +m[3]]; if (g > r + 25 && g > b + 25) green.push(el.tagName + '.' + el.className + ' ' + prop + ' ' + cs[prop]); }
    }
  }
  out.green = green.slice(0, 5);
  if (hasBar) {
    const name = q('.appbar-name'), thread = q('.appbar-title .thread');
    const rng = document.createRange(); rng.selectNodeContents(name);
    const r = rng.getBoundingClientRect(); const ls = parseFloat(getComputedStyle(name).letterSpacing) || 0;
    Object.assign(out, {
      nameText: name.textContent, nameCx: box(name).cx, glyphCx: (r.left + r.right - ls) / 2, threadCx: box(thread).cx,
      threadGap: box(thread).y - box(name).bottom, threadW: box(thread).w,
      taps: [...document.querySelectorAll('.appbar a, .appbar button')].map(el => ({cls: el.className || el.textContent.trim(), ...box(el)})),
      homeHref: q('.appbar-home').getAttribute('href'),
      tabs: [...document.querySelectorAll('.appbar-tabs a')].map(a => a.textContent + (a.getAttribute('aria-current') ? '*' : '')),
    });
  } else {
    const mark = q('.splash-mark'), th = q('.splash > .thread'), nm = q('.splash-name');
    out.splash = mark ? {markW: box(mark).w, markCx: box(mark).cx, threadCx: box(th).cx, name: nm.textContent, nameUpper: getComputedStyle(nm).textTransform} : null;
  }
  return out;
}"""

OLD_BROWSER_JS = r"""() => ({
  scrollWidth: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth,
  inputH: document.querySelector('#username').getBoundingClientRect().height,
  btnH: document.querySelector('button[type=submit]').getBoundingClientRect().height,
  btnW: document.querySelector('button[type=submit]').getBoundingClientRect().width,
  bodyBg: getComputedStyle(document.body).backgroundColor, bodyColor: getComputedStyle(document.body).color,
  thread: getComputedStyle(document.querySelector('.splash > .thread')).backgroundColor,
  threadH: document.querySelector('.splash > .thread').getBoundingClientRect().height,
})"""


def old_browser_css(css):
    """What a browser without CSS variables, flex, grid or dark mode would keep of a stylesheet."""
    css = re.sub(r"@media[^{]*prefers-color-scheme[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}", "", css)
    css = re.sub(r"@import[^;]*;", "", css)

    def clean(m):
        keep = [d for d in m.group(2).split(";") if d.strip() and not re.search(r"var\(|flex|grid|appearance|calc\(|min\(|max\(|clamp\(", d)]
        return m.group(1) + "{" + ";".join(keep) + "}"

    return re.sub(r"([^{}@]+)\{([^{}]*)\}", clean, css)


def main():
    from playwright.sync_api import sync_playwright

    args = sys.argv[1:]
    base = args[args.index("--base") + 1] if "--base" in args else "http://127.0.0.1:3919"
    out = os.path.abspath(args[args.index("--out") + 1] if "--out" in args else "shots")
    os.makedirs(out, exist_ok=True)
    failures, report = [], {}

    def need(label, cond, msg):
        if not cond:
            failures.append("%s: %s" % (label, msg))

    def check_page(label, r, has_bar, scheme, bad, errors, name, tab):
        need(label, r["scrollWidth"] == r["vw"], "sideways scroll: scrollWidth %s vs %s" % (r["scrollWidth"], r["vw"]))
        if has_bar:
            need(label, r["theme"] == ("light" if scheme == "light" else "dark"), "theme is %s" % r["theme"])
            need(label, abs(r["nameCx"] - r["threadCx"]) <= 1 and abs(r["glyphCx"] - r["threadCx"]) <= 1.5,
                 "name not centred over thread: box %.1f glyphs %.1f thread %.1f" % (r["nameCx"], r["glyphCx"], r["threadCx"]))
            need(label, abs(r["threadCx"] - r["vw"] / 2) <= 1, "thread off the page centre")
            need(label, abs(r["threadGap"] - 8) <= 0.5 and r["threadW"] == 48, "thread gap/width %.1f/%.1f" % (r["threadGap"], r["threadW"]))
            for t in r["taps"]:
                need(label, t["h"] >= 44 and t["w"] >= 44, "bar tap target %s is %.0fx%.0f" % (t["cls"], t["w"], t["h"]))
            need(label, r["nameText"] == "Digest", "bar name is %r" % r["nameText"])
            need(label, r["homeHref"] == "https://home.g1zoolu.com", "home goes to %s" % r["homeHref"])
            want = [t + ("*" if t == tab else "") for t in ("today", "feeds", "issues")]
            need(label, r["tabs"] == want, "tabs %s, wanted %s" % (r["tabs"], want))
        else:
            need(label, not r["hasAppbar"], "has an app bar")
            if name == "login":
                s = r["splash"]
                need(label, s and s["markW"] == 64 and abs(s["markCx"] - r["vw"] / 2) <= 1 and abs(s["threadCx"] - r["vw"] / 2) <= 1, "splash mark/thread: %s" % s)
                need(label, s and s["name"] == "Digest" and s["nameUpper"] == "uppercase", "splash name %s" % s)
                need(label, r["scripts"] == [], "the sign-in page has a script: %s" % r["scripts"])
                need(label, (r["bodyBg"] == DUSK_SURFACE) == (scheme == "dark"), "background %s in %s" % (r["bodyBg"], scheme))
        need(label, r["lastIsSignoff"] and r["nothingAfter"], "sign-off is not last")
        need(label, r["sigText"] == "MIKEESTMXM" and r["sigWords"] == 1, "name is %r" % r["sigText"])
        need(label, r["footText"] == MOTTO + " MIKEESTMXM", "sign-off text is %r" % r["footText"])
        need(label, r["footTitleAttrs"] == 0, "title/aria-label inside the sign-off")
        need(label, r["mottoLang"] == "la" and r["footApp"] == "digest" and r["mottoId"], "sign-off attributes")
        need(label, r["bodyFont"].startswith("Figtree"), "body font %s" % r["bodyFont"])
        for h in r["h"]:
            if h["font"].startswith("Fraunces"):
                need(label, "SOFT" in h["v"] and "100" in h["v"] and "WONK" in h["v"], "%s variation settings %r" % (h["tag"], h["v"]))
            elif "splash-name" not in h["cls"]:
                need(label, False, "%s not in Fraunces: %s" % (h["tag"], h["font"]))
        need(label, r["sepDotText"], "a separator dot lost its character")
        need(label, not r["green"], "green: %s" % r["green"])
        need(label, not bad, "failed requests: %s" % bad)
        need(label, not errors, "console errors: %s" % errors)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None)

        for size, (w, h) in SIZES.items():
            for scheme in ("light", "dark"):
                sl = "%s-%s" % (size, "day" if scheme == "light" else "dusk")
                ctx = browser.new_context(viewport={"width": w, "height": h}, color_scheme=scheme,
                                          device_scale_factor=2, is_mobile=(w < 700), has_touch=(w < 700))
                page = ctx.new_page()
                bad, errors = [], []
                page.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" and not m.location.get("url", "").endswith("/favicon.ico") else None)
                page.on("pageerror", lambda e: errors.append(str(e)))

                # signed out: the sign-in page
                page.goto(base + "/login", wait_until="networkidle")
                page.evaluate("document.fonts.ready")
                label = "login-%s" % sl
                r = page.evaluate(CHECKS_JS, False)
                report[label] = r
                page.screenshot(path=os.path.join(out, "%s.png" % label), full_page=True)
                check_page(label, r, False, scheme, bad, errors, "login", None)

                # sign in through the real form, then every page
                page.fill("#username", "mharm")
                page.fill("#password", PASSWORD)
                page.click("button[type=submit]")
                page.wait_for_url(base + "/", wait_until="networkidle")
                bad.clear()
                errors.clear()
                for name, (path, has_bar, tab) in PAGES.items():
                    page.goto(base + path, wait_until="networkidle")
                    page.evaluate("document.fonts.ready")
                    label = "%s-%s" % (name, sl)
                    r = page.evaluate(CHECKS_JS, has_bar)
                    report[label] = r
                    page.screenshot(path=os.path.join(out, "%s.png" % label), full_page=True)
                    check_page(label, r, has_bar, scheme, bad, errors, name, tab)
                    if name == "dashboard":
                        need(label, r["sepDots"] >= 3, "dashboard has %d separator dots" % r["sepDots"])
                        need(label, {"Fraunces", "Lekton", "Figtree"} <= set(r["fonts"]), "fonts loaded: %s" % r["fonts"])
                        need(label, r["metaFont"] and r["metaFont"].startswith("Lekton"), "meta font %s" % r["metaFont"])

                # The checkbox and the send buttons (htmx). One article, found by id, is put back each time.
                page.goto(base + "/", wait_until="networkidle")
                tid = page.locator(".folder").first.locator(".article:not(.excluded)").first.get_attribute("id")
                box = lambda: page.locator("#%s input.check" % tid)
                label = "dashboard-%s" % sl
                armed = "() => { window.__done = 0; window.__errs = 0; if (!window.__armed) { window.__armed = true; document.body.addEventListener('htmx:afterRequest', () => { window.__done++; }); document.body.addEventListener('htmx:responseError', () => { window.__errs++; }); } }"

                def flip(how):
                    page.evaluate(armed)
                    if how == "click":
                        box().click()
                    else:
                        box().focus()
                        page.keyboard.press("Space")
                    page.wait_for_function("() => window.__done > 0", timeout=5000)

                def reload():
                    page.reload(wait_until="networkidle")

                need(label, box().is_checked(), "test article starts ticked")
                flip("click")
                reload()
                need(label, not box().is_checked(), "unticking did not stick (server state)")
                need(label, page.locator("#%s" % tid).evaluate("e => getComputedStyle(e.querySelector('.title')).color") != page.locator(".article:not(.excluded) .title").first.evaluate("e => getComputedStyle(e).color"), "an unticked article does not look different")
                page.locator("button.act", has_text="send all").click()
                page.wait_for_selector("#send-result .result", timeout=5000)
                page.screenshot(path=os.path.join(out, "dashboard-%s-after-click.png" % sl))
                reload()
                flip("click")
                reload()
                need(label, box().is_checked(), "ticking again did not stick")
                # keyboard: Space ticks the box and focus stays on it
                flip("space")
                need(label, page.evaluate("() => document.activeElement.classList.contains('check')") and not box().is_checked(), "Space did not toggle the box, or focus moved")
                reload()
                need(label, not box().is_checked(), "the server did not keep the keyboard change")
                flip("space")
                reload()
                need(label, box().is_checked(), "could not put the box back with the keyboard")
                # a failed request puts the box back
                page.evaluate(armed)
                page.route("**/toggle", lambda route: route.fulfill(status=500, body="no"))
                box().click()
                page.wait_for_function("() => window.__errs > 0", timeout=5000)
                page.wait_for_timeout(200)
                need(label, box().is_checked(), "a failed toggle left the box flipped")
                page.unroute("**/toggle")
                ctx.close()

        # JavaScript off: sign in (the Kindle's way), then the dashboard and the archive still work
        ctx = browser.new_context(viewport={"width": 600, "height": 800}, java_script_enabled=False)
        page = ctx.new_page()
        bad = []
        page.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
        page.goto(base + "/login")
        page.fill("#username", "mharm")
        page.fill("#password", PASSWORD)
        page.click("button[type=submit]")
        page.wait_for_url(base + "/", wait_until="load")
        need("no-js", "Dashboard" in page.title(), "dashboard did not load after a no-JS sign-in (%s)" % page.title())
        for path in ("/issues", "/issues/longreads", "/feeds", "/settings"):
            page.goto(base + path)
            need("no-js", page.locator("footer.signoff").count() == 1, "%s: no sign-off with JS off" % path)
        page.goto(base + "/issues")
        page.screenshot(path=os.path.join(out, "issues-nojs.png"), full_page=True)
        page.goto(base + "/issues/longreads")
        link = page.locator("a.big", has_text="Download").first.get_attribute("href")
        need("no-js", link and link.startswith("/issues/longreads/") and link.endswith(".mobi"), "download link is %s" % link)
        need("no-js", not [b for b in bad if "favicon" not in b[1] and "cover.jpg" not in b[1]], "failed requests: %s" % bad)
        ctx.close()

        # An old browser: no CSS variables, flex, grid or dark mode, 600px wide. Strip those and look.
        for scheme in ("light", "dark"):
            tag = "old-browser-%s" % ("day" if scheme == "light" else "dusk")
            ctx = browser.new_context(viewport={"width": 600, "height": 900}, java_script_enabled=False, color_scheme=scheme)
            page = ctx.new_page()

            def strip(route):
                resp = route.fetch()
                body = resp.text()
                ctype = resp.headers.get("content-type") or ""
                if "text/css" in ctype:
                    body = old_browser_css(body)
                elif "text/html" in ctype:
                    body = re.sub(r"<style>(.*?)</style>", lambda m: "<style>" + old_browser_css(m.group(1)) + "</style>", body, flags=re.S)
                route.fulfill(response=resp, body=body)

            page.route("**/*", strip)
            page.goto(base + "/login", wait_until="networkidle")
            page.screenshot(path=os.path.join(out, "login-%s.png" % tag), full_page=True)
            s = page.evaluate(OLD_BROWSER_JS)
            report["login-" + tag] = s
            need(tag, s["scrollWidth"] <= s["vw"], "login overflows without flex/vars: %s" % s)
            need(tag, s["inputH"] >= 48 and s["btnH"] >= 60, "login controls are small: %s" % s)
            need(tag, s["bodyColor"] == "rgb(0, 0, 0)" and s["bodyBg"] in ("rgba(0, 0, 0, 0)", "rgb(255, 255, 255)"), "not black on white: %s" % s)
            need(tag, s["thread"] == "rgb(0, 0, 0)" and s["threadH"] == 2, "thread has no plain fallback: %s" % s)
            # signed in, the archive: the separator is still a visible "." between the items
            page.fill("#username", "mharm")
            page.fill("#password", PASSWORD)
            page.click("button[type=submit]")
            page.wait_for_url(base + "/", wait_until="load")
            page.goto(base + "/issues", wait_until="networkidle")
            page.screenshot(path=os.path.join(out, "issues-%s.png" % tag), full_page=True)
            d = page.evaluate("() => { const e = document.querySelector('.sep-dot'); const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return {w: b.width, h: b.height, color: cs.color, fontSize: cs.fontSize, text: e.textContent}; }")
            report["dot-" + tag] = d
            need(tag, d["text"] == "·" and d["w"] > 0 and d["fontSize"] != "0px" and d["color"] == "rgb(0, 0, 0)", "separator not visible without variables: %s" % d)
            ctx.close()
        browser.close()

    with open(os.path.join(out, "layout-check.json"), "w") as fh:
        json.dump(report, fh, indent=2)
    for f in failures:
        print("FAIL", f)
    print("%d checks failed; screenshots in %s" % (len(failures), out))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

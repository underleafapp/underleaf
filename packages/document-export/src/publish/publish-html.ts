import { resolveTheme, type ResolvedTheme } from "@underleaf/document-core/theme"
import { escapeHtml } from "../print/print-front"
import { renderPrintHtml, type PrintableDocument, type PrintHtml, type RenderPrintHtmlOptions } from "../print/print-document"

/**
 * One document, other outputs: the print HTML (same block components, same
 * theme tokens) wrapped for a screen. `web` is a responsive reading page,
 * `slides` a keyboard-driven deck, `email` a table-wrapped, inline-styled
 * message body. Nothing here accepts raw CSS; the look is the document's theme.
 */

export type PublishKind = "web" | "slides" | "email"

export interface PublishedHtml {
  html: string
  title: string
  /** Notes for the author, e.g. things this output cannot show. */
  notes: { code: string; message: string }[]
}

export type PublishDocument = PrintableDocument

export interface PublishOptions extends RenderPrintHtmlOptions {
  /** Short text for link previews; defaults to the first paragraph. */
  description?: string
}

/**
 * Footnotes print at the foot of their page; on screen they become numbered
 * superscript links and an endnote list. Runs in a browser (page script or the
 * email rasterizer); `root` is the element holding the document.
 */
export const FOOTNOTES_TO_ENDNOTES_JS = String.raw`function ulEndnotes(root, host) {
  var notes = Array.prototype.slice.call(root.querySelectorAll('.ul-footnote'));
  if (!notes.length) return;
  var list = document.createElement('ol');
  list.className = 'ul-endnotes';
  notes.forEach(function (note, index) {
    var n = index + 1;
    var item = document.createElement('li');
    item.id = 'fn-' + n;
    while (note.firstChild) item.appendChild(note.firstChild);
    var back = document.createElement('a');
    back.href = '#fnref-' + n;
    back.textContent = ' ↩';
    back.className = 'ul-endnote-back';
    item.appendChild(back);
    list.appendChild(item);
    var sup = document.createElement('sup');
    sup.className = 'ul-footnote-call';
    var link = document.createElement('a');
    link.id = 'fnref-' + n;
    link.href = '#fn-' + n;
    link.textContent = String(n);
    sup.appendChild(link);
    note.replaceWith(sup);
  });
  var heading = document.createElement('h2');
  heading.className = 'ul-endnotes-title';
  heading.textContent = 'Notes';
  host.appendChild(heading);
  host.appendChild(list);
}`

function textOf(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim()
}

function firstParagraph(body: string): string {
  const match = /<p\b[^>]*>([\s\S]*?)<\/p>|<div[^>]*class="[^"]*slate-p[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(body)
  return textOf(match?.[1] ?? match?.[2] ?? "").slice(0, 200)
}

interface OutlineEntry { level: number; id: string; text: string }

/** h1–h3 with block ids, for the web page's outline. */
function outlineOf(body: string): OutlineEntry[] {
  const entries: OutlineEntry[] = []
  const heading = /<h([1-3])\b([^>]*)>([\s\S]*?)<\/h\1>/g
  for (let match = heading.exec(body); match; match = heading.exec(body)) {
    const id = /\sid="([^"]+)"/.exec(match[2] ?? "")?.[1]
    // The heading number belongs to the print layout; the outline uses plain text.
    const text = textOf((match[3] ?? "").replace(/<span[^>]*ul-heading-number[^>]*>[\s\S]*?<\/span>/, ""))
    if (id && text) entries.push({ level: Number(match[1]), id, text })
  }
  return entries
}

function metaTags(title: string, description: string, theme: ResolvedTheme): string {
  return `<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="${theme.dark ? "dark" : "light"}">
<meta name="theme-color" content="${theme.bg}">
<meta name="generator" content="Underleaf">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:type" content="article">
${description ? `<meta name="description" content="${escapeHtml(description)}">\n<meta property="og:description" content="${escapeHtml(description)}">` : ""}`
}

function documentShell(print: PrintHtml, head: string, bodyHtml: string, extraCss: string, fontCss: string | undefined): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(print.title)}</title>
${head}
<style>${fontCss ?? ""}</style>
<style>${print.css}${extraCss}</style>
</head>
<body>
${bodyHtml}
</body>
</html>`
}

async function printFor(document: PublishDocument, options: PublishOptions): Promise<PrintHtml> {
  return renderPrintHtml(document, { ...(options.fontCss ? { fontCss: options.fontCss } : {}), ...(options.plugins ? { plugins: options.plugins } : {}) })
}

// ---------------------------------------------------------------------------
// Web page

const WEB_CSS = String.raw`
@media screen {
  html { font-size: clamp(16px, 0.35vw + 15px, 19px); scroll-behavior: smooth; scroll-padding-top: 1.5rem; }
  body { background: var(--ul-bg); }
  .ul-page { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0 3rem; max-width: 74rem; margin: 0 auto; padding: 0 clamp(1.1rem, 4vw, 2.5rem); }
  .ul-doc { min-width: 0; max-width: 44rem; width: 100%; margin: 0 auto; padding: clamp(2rem, 6vw, 4.5rem) 0 6rem; }
  .ul-cover { min-height: 0; padding: clamp(1.5rem, 8vw, 5rem) 0 clamp(2rem, 6vw, 3.5rem); margin-bottom: 2.5rem; border-bottom: 1px solid var(--ul-rule); break-after: auto; }
  .ul-body { columns: auto !important; }
  .ul-outline { display: none; font-size: 0.82rem; line-height: 1.4; }
  .ul-outline-title { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--ul-faint); margin: 0 0 0.7rem; }
  .ul-outline ol { list-style: none; margin: 0; padding: 0; }
  .ul-outline li { margin: 0; }
  .ul-outline a { display: block; padding: 0.28rem 0 0.28rem 0.75rem; margin-left: -1px; border-left: 1px solid var(--ul-rule); color: var(--ul-muted); text-decoration: none; }
  .ul-outline a:hover { color: var(--ul-ink); }
  .ul-outline a[aria-current="true"] { color: var(--ul-accent); border-left-color: var(--ul-accent); }
  .ul-outline .l2 a { padding-left: 1.5rem; }
  .ul-outline .l3 a { padding-left: 2.25rem; }
  .ul-outline-mobile { margin: 0 0 2rem; border: 1px solid var(--ul-rule); border-radius: var(--ul-radius); padding: 0.6rem 0.9rem; font-size: 0.9rem; }
  .ul-outline-mobile summary { cursor: pointer; color: var(--ul-muted); }
  .ul-outline-mobile ol { list-style: none; margin: 0.6rem 0 0; padding: 0; }
  .ul-outline-mobile a { display: block; padding: 0.25rem 0; }
  .ul-outline-mobile .l2 { padding-left: 1rem; } .ul-outline-mobile .l3 { padding-left: 2rem; }
  [aria-label="Page break"] { display: none; }
  [aria-label="Page break"] + * { break-before: auto; }
  pre { overflow-x: auto; white-space: pre; overflow-wrap: normal; }
  table { display: block; overflow-x: auto; }
  .ul-endnotes { padding-left: 1.4em; font-size: 0.9em; color: var(--ul-muted); }
  .ul-endnotes li { margin: 0.4em 0; }
  .ul-endnote-back, .ul-footnote-call a { text-decoration: none; }
  .ul-footnote-call { line-height: 0; font-size: 0.75em; }
  .ul-footer { margin-top: 4rem; padding-top: 1.2rem; border-top: 1px solid var(--ul-rule); font-size: 0.8rem; color: var(--ul-faint); }
  .ul-footer a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
  @media (min-width: 70rem) {
    .ul-page.has-outline { grid-template-columns: 15rem minmax(0, 44rem); justify-content: center; }
    .ul-page.has-outline .ul-outline { display: block; position: sticky; top: 4.5rem; align-self: start; max-height: calc(100vh - 6rem); overflow-y: auto; padding-bottom: 2rem; grid-column: 1; grid-row: 1; }
    .ul-page.has-outline .ul-doc { grid-column: 2; margin: 0; }
    .ul-outline-mobile { display: none; }
  }
}
@media print { .ul-outline, .ul-outline-mobile, .ul-footer { display: none; } }
`

const WEB_SCRIPT = String.raw`${FOOTNOTES_TO_ENDNOTES_JS}
(function () {
  var doc = document.querySelector('.ul-doc');
  if (doc) ulEndnotes(doc.querySelector('.ul-body') || doc, doc.querySelector('.ul-body') || doc);
  var links = Array.prototype.slice.call(document.querySelectorAll('.ul-outline a'));
  if (!links.length || !('IntersectionObserver' in window)) return;
  var byId = {};
  links.forEach(function (link) { byId[link.getAttribute('href').slice(1)] = link; });
  var current = null;
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      var link = byId[entry.target.id];
      if (!link || link === current) return;
      if (current) current.removeAttribute('aria-current');
      link.setAttribute('aria-current', 'true');
      current = link;
    });
  }, { rootMargin: '0px 0px -75% 0px' });
  Object.keys(byId).forEach(function (id) { var el = document.getElementById(id); if (el) observer.observe(el); });
})();`

function outlineList(entries: readonly OutlineEntry[]): string {
  return `<ol>${entries.map((entry) => `<li class="l${entry.level}"><a href="#${escapeHtml(entry.id)}">${escapeHtml(entry.text)}</a></li>`).join("")}</ol>`
}

/** A responsive reading page: a comfortable column, an outline beside it on wide screens, the theme's colors (dark included). */
export async function renderWebPage(document: PublishDocument, options: PublishOptions = {}): Promise<PublishedHtml> {
  const print = await printFor(document, options)
  const theme = resolveTheme(document.publishing)
  const outline = outlineOf(print.body).filter((entry) => entry.level <= 2 || print.body.length < 60_000)
  const hasOutline = outline.length >= 3
  const description = options.description ?? firstParagraph(print.body)
  const bodyHtml = `<div class="ul-page${hasOutline ? " has-outline" : ""}">
${hasOutline ? `<nav class="ul-outline" aria-label="Outline"><p class="ul-outline-title">On this page</p>${outlineList(outline)}</nav>` : ""}
<article class="ul-doc">
${hasOutline ? `<details class="ul-outline-mobile"><summary>On this page</summary>${outlineList(outline)}</details>` : ""}
${print.body}
<footer class="ul-footer">Made with <a href="https://underleaf.xyz">Underleaf</a></footer>
</article>
</div>
<script>${WEB_SCRIPT}</script>`
  return {
    html: documentShell(print, metaTags(print.title, description, theme), bodyHtml, `${WEB_CSS}${options.extraCss ?? ""}`, options.fontCss),
    title: print.title,
    notes: [],
  }
}

// ---------------------------------------------------------------------------
// Slides

const SLIDES_CSS = String.raw`
@page { size: 1280px 720px; margin: 0; }
html, body { height: 100%; margin: 0; overflow: hidden; }
html { font-size: 28px; line-height: 1.4; }
@media print { html, body { overflow: visible; height: auto; } }
body { background: #0b0b0c; }
.ul-stage { position: fixed; inset: 0; display: grid; place-items: center; }
.ul-deck-source { display: none; }
.ul-deck { position: relative; width: 1280px; height: 720px; transform-origin: center center; flex: none; }
.ul-slide { position: absolute; inset: 0; box-sizing: border-box; padding: 64px 88px 72px; background: var(--ul-bg); color: var(--ul-ink); overflow: hidden; opacity: 0; visibility: hidden; transition: opacity 0.18s ease; display: flex; flex-direction: column; justify-content: center; }
.ul-slide.is-current { opacity: 1; visibility: visible; }
.ul-slide.is-title { align-items: flex-start; }
.ul-slide.is-title h1, .ul-slide.is-title .ul-cover-title { font-size: 2.9em; line-height: 1.1; }
.ul-slide > * { flex: none; }
.ul-slide h1 { font-size: 1.9em; margin-top: 0; }
.ul-slide h2 { font-size: 1.55em; margin-top: 0; }
.ul-slide h3 { font-size: 1.2em; }
.ul-slide p, .ul-slide li { orphans: 1; widows: 1; }
.ul-slide pre { font-size: 0.62em; }
.ul-slide table { font-size: 0.8em; }
.ul-slide figure { margin: 0.4em auto; }
.ul-slide figure img, .ul-slide .ul-chart-svg > svg { max-height: 360px; }
.ul-slide .ul-chart { width: 78%; }
.ul-slide .ul-cover { min-height: 0; break-after: auto; page: auto; }
.ul-slide-number { position: absolute; right: 32px; bottom: 22px; font-size: 0.5em; color: var(--ul-faint); }
.ul-progress { position: fixed; left: 0; bottom: 0; height: 3px; background: var(--ul-accent); width: 0; transition: width 0.2s; z-index: 5; }
.ul-hint { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); font: 12px/1 system-ui, sans-serif; color: #ffffffb0; background: #000000a0; padding: 7px 12px; border-radius: 99px; transition: opacity 0.4s; pointer-events: none; z-index: 6; }
.ul-nav { position: fixed; top: 0; bottom: 0; width: 18%; z-index: 4; cursor: pointer; background: none; border: 0; }
.ul-nav.prev { left: 0; } .ul-nav.next { right: 0; }
.ul-overview .ul-stage { position: static; display: block; overflow: auto; padding: 24px; height: 100vh; box-sizing: border-box; }
.ul-overview .ul-deck { width: auto; height: auto; transform: none !important; display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 20px; }
.ul-overview .ul-slide { position: relative; inset: auto; width: 1280px; height: 720px; opacity: 1; visibility: visible; zoom: 0.25; cursor: pointer; outline: 4px solid transparent; }
.ul-overview .ul-slide.is-current { outline-color: var(--ul-accent); }
.ul-overview html, .ul-overview body { overflow: auto; }
.ul-overview .ul-nav, .ul-overview .ul-hint { display: none; }
@media print {
  body { background: none; }
  .ul-stage { position: static; display: block; }
  .ul-deck { width: auto; height: auto; transform: none !important; }
  .ul-slide { position: relative; inset: auto; width: 1280px; height: 720px; opacity: 1; visibility: visible; break-after: page; page-break-after: always; }
  .ul-nav, .ul-hint, .ul-progress, .ul-slide-number { display: none; }
}
`

const SLIDES_SCRIPT = String.raw`${FOOTNOTES_TO_ENDNOTES_JS}
(function () {
  var source = document.querySelector('.ul-deck-source');
  var deck = document.querySelector('.ul-deck');
  var W = 1280, H = 720;
  function isBreak(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'HR' || el.getAttribute('aria-label') === 'Page break') return true;
    return el.firstElementChild && el.children.length === 1 && el.firstElementChild.tagName === 'HR';
  }
  function headingLevel(el) {
    var node = /^H[1-6]$/.test(el.tagName) ? el : (el.children.length === 1 && /^H[1-6]$/.test(el.firstElementChild.tagName) ? el.firstElementChild : null);
    return node ? Number(node.tagName.slice(1)) : 0;
  }
  function flatten(root) {
    var blocks = [];
    Array.prototype.slice.call(root.children).forEach(function (child) {
      // The static editor wraps the blocks in one container; its children are the blocks.
      if (/^(LINK|STYLE|SCRIPT)$/.test(child.tagName)) return;
      if (child.classList.contains('slate-editor')) blocks = blocks.concat(flatten(child));
      else blocks.push(child);
    });
    return blocks;
  }
  var cover = source.querySelector('.ul-cover');
  var main = source.querySelector('.ul-body');
  if (main) ulEndnotes(main, main);
  var blocks = main ? flatten(main) : [];
  var slides = [], slide = null;
  function start(isTitle) { slide = document.createElement('section'); slide.className = 'ul-slide' + (isTitle ? ' is-title' : ''); slides.push(slide); }
  if (cover) { start(true); slide.appendChild(cover); slide = null; }
  blocks.forEach(function (block) {
    if (isBreak(block)) { slide = null; return; }
    var level = headingLevel(block);
    if (level && level <= 2 || !slide) {
      var title = !cover && !slides.length && level === 1;
      start(title);
    }
    slide.appendChild(block);
  });
  slides.forEach(function (s, i) {
    var num = document.createElement('div'); num.className = 'ul-slide-number'; num.textContent = String(i + 1) + ' / ' + slides.length; s.appendChild(num);
    deck.appendChild(s);
  });
  var index = 0;
  var progress = document.querySelector('.ul-progress');
  function show(n) {
    index = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach(function (s, i) { s.classList.toggle('is-current', i === index); });
    if (progress) progress.style.width = (slides.length > 1 ? (index / (slides.length - 1)) * 100 : 100) + '%';
    try { history.replaceState(null, '', '#' + (index + 1)); } catch (e) {}
  }
  function fit() {
    if (document.documentElement.classList.contains('ul-overview')) return;
    var scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    deck.style.transform = 'scale(' + scale + ')';
    // A slide that overflows shrinks its text rather than clipping.
    slides.forEach(function (s) {
      s.style.fontSize = '';
      var size = 28;
      while (s.scrollHeight > H + 1 && size > 16) { size -= 1; s.style.fontSize = size + 'px'; }
    });
  }
  function overview(on) {
    document.documentElement.classList.toggle('ul-overview', on);
    deck.style.transform = '';
    if (!on) fit();
  }
  document.addEventListener('keydown', function (event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    var k = event.key;
    if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'Enter') { show(index + 1); event.preventDefault(); }
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace') { show(index - 1); event.preventDefault(); }
    else if (k === 'Home') show(0);
    else if (k === 'End') show(slides.length - 1);
    else if (k === 'f') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); }
    else if (k === 'o' || k === 'Escape') overview(k === 'o' ? !document.documentElement.classList.contains('ul-overview') : false);
  });
  slides.forEach(function (s, i) { s.addEventListener('click', function () { if (document.documentElement.classList.contains('ul-overview')) { overview(false); show(i); } }); });
  var prev = document.querySelector('.ul-nav.prev'), next = document.querySelector('.ul-nav.next');
  if (prev) prev.addEventListener('click', function () { show(index - 1); });
  if (next) next.addEventListener('click', function () { show(index + 1); });
  var touchX = null;
  document.addEventListener('touchstart', function (e) { touchX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', function (e) { if (touchX === null) return; var dx = e.changedTouches[0].clientX - touchX; if (Math.abs(dx) > 40) show(index + (dx < 0 ? 1 : -1)); touchX = null; });
  window.addEventListener('resize', fit);
  window.addEventListener('hashchange', function () { var n = parseInt(location.hash.slice(1), 10); if (n) show(n - 1); });
  var hint = document.querySelector('.ul-hint');
  if (hint) setTimeout(function () { hint.style.opacity = '0'; }, 3500);
  document.fonts && document.fonts.ready ? document.fonts.ready.then(function () { fit(); }) : fit();
  show(parseInt(location.hash.slice(1), 10) ? parseInt(location.hash.slice(1), 10) - 1 : 0);
  fit();
  document.documentElement.setAttribute('data-slides', String(slides.length));
})();`

/**
 * A slide deck: 16:9, a new slide at every h1/h2 or divider, cover and front
 * matter as the title slide. Arrow keys, swipe, "o" for the overview, "f" for
 * fullscreen; printing gives one slide per page.
 */
export async function renderSlidesHtml(document: PublishDocument, options: PublishOptions = {}): Promise<PublishedHtml> {
  const print = await printFor(document, options)
  const theme = resolveTheme(document.publishing)
  const description = options.description ?? firstParagraph(print.body)
  const bodyHtml = `<div class="ul-stage"><div class="ul-deck"></div></div>
<div class="ul-deck-source">${print.body}</div>
<button class="ul-nav prev" aria-label="Previous slide"></button><button class="ul-nav next" aria-label="Next slide"></button>
<div class="ul-progress"></div>
<div class="ul-hint">← → to move · o overview · f fullscreen</div>
<script>${SLIDES_SCRIPT}</script>`
  const notes: PublishedHtml["notes"] = []
  return {
    html: documentShell(print, metaTags(print.title, description, theme), bodyHtml, `${SLIDES_CSS}${options.extraCss ?? ""}`, options.fontCss),
    title: print.title,
    notes,
  }
}

// ---------------------------------------------------------------------------
// Email

const EMAIL_WIDTH = 600

interface EmailPalette { bg: string; ink: string; muted: string; rule: string; fill: string; accent: string; heading: string; font: string; headingFont: string; mono: string; radius: number }

function emailPalette(theme: ResolvedTheme): EmailPalette {
  // Email clients drop web fonts; keep the document's character with a safe stack of the same kind.
  const serif = `Georgia, 'Times New Roman', serif`
  const sans = `-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif`
  const headingSerif = /serif|georgia|times|garamond|palatino|lora|merriweather/i.test(theme.headingFamily) && !/sans/i.test(theme.headingFamily)
  return {
    bg: theme.bg, ink: theme.ink, muted: theme.muted, rule: theme.rule, fill: theme.fill, accent: theme.accent, heading: theme.heading,
    font: theme.serifBody ? serif : sans,
    headingFont: headingSerif ? serif : sans,
    mono: `ui-monospace, 'SF Mono', Menlo, Consolas, monospace`,
    radius: Math.round(theme.radius * 1.333),
  }
}

function mergeStyle(attrs: string, style: string): string {
  const existing = /\sstyle="([^"]*)"/.exec(attrs)
  if (!existing) return `${attrs} style="${style}"`
  return attrs.replace(existing[0], ` style="${style}${existing[1] ?? ""}"`)
}

/** Per-tag inline styles for the elements the block components emit. Clients that strip <style> still get a finished look. */
export function inlineEmailStyles(body: string, theme: ResolvedTheme): string {
  const p = emailPalette(theme)
  const [h1 = 2, h2 = 1.5, h3 = 1.2, h4 = 1.05] = theme.scale
  const headingBase = `font-family:${p.headingFont};color:${p.heading};font-weight:${theme.tokens.headingWeight === "bold" ? 700 : 400};line-height:1.25;`
  const rules: Record<string, string> = {
    p: `margin:0 0 14px;`,
    h1: `${headingBase}font-size:${Math.round(h1 * 16)}px;margin:28px 0 12px;`,
    h2: `${headingBase}font-size:${Math.round(h2 * 16)}px;margin:26px 0 10px;`,
    h3: `${headingBase}font-size:${Math.round(h3 * 16)}px;margin:22px 0 8px;`,
    h4: `${headingBase}font-size:${Math.round(h4 * 16)}px;margin:18px 0 6px;`,
    h5: `${headingBase}font-size:16px;margin:16px 0 6px;`,
    h6: `${headingBase}font-size:14px;margin:16px 0 6px;color:${p.muted};`,
    a: `color:${p.accent};text-decoration:underline;`,
    blockquote: `margin:16px 0;padding:2px 0 2px 16px;border-left:3px solid ${p.rule};color:${p.muted};`,
    pre: `margin:16px 0;padding:12px 14px;background:${p.fill};border:1px solid ${p.rule};border-radius:${p.radius}px;font-family:${p.mono};font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word;`,
    code: `font-family:${p.mono};font-size:0.88em;background:${p.fill};padding:1px 4px;border-radius:${Math.max(2, p.radius - 2)}px;`,
    table: `width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;`,
    th: `text-align:left;vertical-align:top;padding:8px 10px;border-bottom:2px solid ${p.ink};font-weight:700;`,
    td: `text-align:left;vertical-align:top;padding:8px 10px;border-bottom:1px solid ${p.rule};`,
    hr: `border:0;border-top:1px solid ${p.rule};margin:24px 0;`,
    img: `display:block;max-width:100%;height:auto;margin:16px auto;border-radius:${p.radius}px;border:0;`,
    figure: `margin:16px 0;text-align:center;`,
    figcaption: `font-size:13px;color:${p.muted};margin-top:6px;`,
    ul: `margin:0;padding-left:22px;`,
    ol: `margin:0;padding-left:22px;`,
    li: `margin:0 0 4px;`,
    aside: `margin:16px 0;padding:12px 16px;background:${p.fill};border-left:3px solid ${p.accent};border-radius:${p.radius}px;`,
  }
  // The static editor's paragraphs are <div class="slate-p">; they get the paragraph rule too.
  // List items are paragraphs of their own, already indented by level on the wrapper: keep them tight and drop the list's own margin.
  const withParagraphs = body
    .replace(/<(ul|ol)\b([^>]*)>/g, (_tag, name: string, attrs: string) => `<${name}${attrs.replace(/margin-left:[^;"]*;?/, "")}>`)
    .replace(/<div\b([^>]*\bclass="[^"]*\bslate-p\b[^"]*"[^>]*)>(?=<(?:ul|ol)\b)/g, (_tag, attrs: string) => `<div${mergeStyle(attrs, "margin:0 0 4px;")}>`)
    .replace(/<div\b([^>]*\bclass="[^"]*\bslate-p\b[^"]*"[^>]*)>/g, (tag, attrs: string) => (/margin:0 0 4px/.test(attrs) ? tag : `<div${mergeStyle(attrs, rules.p ?? "")}>`))
  return withParagraphs.replace(/<(p|h[1-6]|a|blockquote|pre|code|table|th|td|hr|img|figure|figcaption|ul|ol|li|aside)\b([^>]*?)(\/?)>/g, (tag, name: string, attrs: string, close: string) => {
    const style = rules[name]
    return style ? `<${name}${mergeStyle(attrs, style)}${close}>` : tag
  })
}

/** Remove what no mail client renders: scripts, forms, media, hidden details. */
function stripForEmail(body: string): string {
  return body
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<(video|audio|iframe|object|embed|form|details)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/\sclass="[^"]*"/g, (cls) => (/slate-p/.test(cls) ? cls : ""))
    .replace(/\s(?:data-[a-z-]+|contenteditable|tabindex)(?:="[^"]*")?/gi, "")
}

export interface EmailOptions extends PublishOptions {
  /**
   * Browser step: receives the rendered page and returns the body HTML with
   * charts, diagrams and math swapped for images and footnotes turned into
   * endnotes. Without it those parts are left as they are and noted.
   */
  prepareBody?: (page: { html: string }) => Promise<string>
}

/** A message body: one 600px column in nested tables, inline styles, the theme's colors, preheader text from the first paragraph. */
export async function renderEmailHtml(document: PublishDocument, options: EmailOptions = {}): Promise<PublishedHtml> {
  const print = await renderPrintHtml(document, { ...(options.plugins ? { plugins: options.plugins } : {}) })
  const theme = resolveTheme(document.publishing)
  const p = emailPalette(theme)
  const notes: PublishedHtml["notes"] = []
  let body = print.body
  if (options.prepareBody) {
    body = await options.prepareBody({ html: print.html })
  } else if (/<svg\b|class="katex/.test(body)) {
    notes.push({ code: "email-visuals-not-rasterized", message: "Charts, diagrams and equations stay as SVG/HTML here, which many mail clients do not show. Export through the CLI or MCP to get them as images." })
  }
  const preheader = options.description ?? firstParagraph(body)
  const inner = inlineEmailStyles(stripForEmail(body), theme)
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="${theme.dark ? "dark" : "light"}">
<meta name="supported-color-schemes" content="${theme.dark ? "dark" : "light"}">
<title>${escapeHtml(print.title)}</title>
<style>
  body { margin: 0; padding: 0; }
  img { -ms-interpolation-mode: bicubic; }
  @media (max-width: 640px) { .ul-email-column { width: 100% !important; } .ul-email-pad { padding: 20px 16px !important; } }
</style>
</head>
<body style="margin:0;padding:0;background:${p.bg};">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${p.bg}" style="background:${p.bg};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="ul-email-column" width="${EMAIL_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${EMAIL_WIDTH}px;max-width:100%;">
<tr><td class="ul-email-pad" style="padding:28px 32px;font-family:${p.font};font-size:16px;line-height:1.6;color:${p.ink};">
${inner}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
  return { html, title: print.title, notes }
}

/** Dispatch by kind, for callers that take the output kind as data. */
export function renderPublished(kind: PublishKind, document: PublishDocument, options: EmailOptions = {}): Promise<PublishedHtml> {
  switch (kind) {
    case "web": return renderWebPage(document, options)
    case "slides": return renderSlidesHtml(document, options)
    case "email": return renderEmailHtml(document, options)
  }
}

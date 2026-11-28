/**
 * The live preview viewer: rendered pages that swap in place as the document
 * changes, keeping the reader's scroll position. Self-contained so it works
 * offline and from the packaged CLI. All URLs are relative to the page, so it
 * can be mounted under any prefix.
 */
export const LIVE_PREVIEW_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Underleaf preview</title>
<style>
:root{color-scheme:light dark;--bg:#e9e8e3;--bar:#f7f6f2;--fg:#1c1b19;--muted:#77736b;--line:rgba(28,27,25,.12);--ok:#2f8f5b;--busy:#c08a1e;--bad:#c2412d;--focus:#3a6fd8;--page-shadow:0 1px 2px rgba(0,0,0,.08),0 4px 16px rgba(0,0,0,.08)}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--bar:#1e1e1c;--fg:#ecebe6;--muted:#9a968d;--line:rgba(236,235,230,.12);--ok:#52b583;--busy:#e0ac45;--bad:#ec6a55;--focus:#7aa2f0;--page-shadow:0 1px 2px rgba(0,0,0,.4),0 4px 18px rgba(0,0,0,.35)}}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.4 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;padding:8px 16px;background:var(--bar);border-bottom:1px solid var(--line)}
.name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.status{display:flex;align-items:center;gap:6px;color:var(--muted);white-space:nowrap}
.dot{width:8px;height:8px;border-radius:50%;background:var(--muted);flex:none}
.status[data-s=ready] .dot{background:var(--ok)}
.status[data-s=rendering] .dot{background:var(--busy);animation:pulse 1s ease-in-out infinite}
.status[data-s=failed] .dot,.status[data-s=offline] .dot{background:var(--bad)}
@keyframes pulse{50%{opacity:.35}}
.spacer{flex:1}
.controls{display:flex;align-items:center;gap:4px}
button,a.button,label.toggle{appearance:none;border:1px solid var(--line);background:transparent;color:inherit;font:inherit;padding:4px 9px;border-radius:6px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
button:hover,a.button:hover,label.toggle:hover{background:var(--line)}
button:focus-visible,a.button:focus-visible,label.toggle:focus-within{outline:2px solid var(--focus);outline-offset:1px}
label.toggle input{margin:0}
.zoom{min-width:44px;text-align:center;color:var(--muted);font-variant-numeric:tabular-nums}
.error{display:none;margin:12px auto 0;max-width:var(--w,820px);padding:10px 12px;border:1px solid color-mix(in srgb,var(--bad) 45%,transparent);background:color-mix(in srgb,var(--bad) 10%,transparent);border-radius:8px;white-space:pre-wrap;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
.error.show{display:block}
main{padding:20px 16px 64px;display:flex;flex-direction:column;align-items:center;gap:20px}
.page{position:relative;width:100%;max-width:var(--w,820px);background:#fff;box-shadow:var(--page-shadow);border-radius:2px}
.page img{display:block;width:100%;height:auto;border-radius:2px}
.page::after{content:"";position:absolute;inset:-3px;border-radius:4px;border:2px solid var(--focus);opacity:0;pointer-events:none;transition:opacity .9s ease-out}
.page.changed::after{opacity:1;transition:none}
.num{position:absolute;right:-2px;bottom:-20px;color:var(--muted);font-size:11px;font-variant-numeric:tabular-nums}
.empty{margin-top:18vh;color:var(--muted);text-align:center}
@media (max-width:560px){header{flex-wrap:wrap}.spacer{display:none}.hide-narrow{display:none}}
@media (prefers-reduced-motion:reduce){.status[data-s=rendering] .dot{animation:none}.page::after{transition:none}}
</style>
</head>
<body>
<header>
  <div class="name" id="name">Underleaf preview</div>
  <div class="status" id="status" data-s="waiting" role="status" aria-live="polite"><span class="dot"></span><span id="status-text">Waiting for the first render…</span></div>
  <div class="spacer"></div>
  <div class="controls">
    <label class="toggle" title="Scroll to the page that changed"><input type="checkbox" id="follow" checked> Follow changes</label>
    <button id="zoom-out" aria-label="Zoom out">−</button>
    <span class="zoom" id="zoom">100%</span>
    <button id="zoom-in" aria-label="Zoom in">+</button>
    <a class="button hide-narrow" id="pdf" href="document.pdf" target="_blank" rel="noopener" hidden>Open PDF</a>
  </div>
</header>
<div class="error" id="error"></div>
<p class="empty" id="empty">Pages appear here as soon as the document renders.</p>
<main id="pages"></main>
<script>
(() => {
  const $ = (id) => document.getElementById(id)
  const pagesEl = $("pages"), statusEl = $("status"), statusText = $("status-text"), errorEl = $("error")
  const views = new Map()
  let snapshot = null, updatedAt = null, online = false
  const store = { get(k){ try { return localStorage.getItem(k) } catch { return null } }, set(k,v){ try { localStorage.setItem(k,v) } catch {} } }
  let zoom = Number(store.get("underleaf-preview-zoom")) || 1
  $("follow").checked = store.get("underleaf-preview-follow") !== "0"
  $("follow").addEventListener("change", (e) => store.set("underleaf-preview-follow", e.target.checked ? "1" : "0"))
  function applyZoom(){ document.documentElement.style.setProperty("--w", Math.round(820 * zoom) + "px"); $("zoom").textContent = Math.round(zoom * 100) + "%"; store.set("underleaf-preview-zoom", String(zoom)) }
  $("zoom-in").onclick = () => { zoom = Math.min(3, +(zoom + 0.1).toFixed(2)); applyZoom() }
  $("zoom-out").onclick = () => { zoom = Math.max(0.4, +(zoom - 0.1).toFixed(2)); applyZoom() }
  applyZoom()

  function ago(iso){ const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)); return s < 5 ? "just now" : s < 60 ? s + "s ago" : s < 3600 ? Math.round(s / 60) + "m ago" : new Date(iso).toLocaleTimeString() }
  function setStatus(){
    if (!online) { statusEl.dataset.s = "offline"; statusText.textContent = "Disconnected, retrying…"; return }
    if (!snapshot) return
    statusEl.dataset.s = snapshot.status
    statusText.textContent = snapshot.status === "rendering" ? "Rendering…"
      : snapshot.status === "failed" ? "Render failed" + (snapshot.pages.length ? ", showing the last good version" : "")
      : snapshot.status === "ready" ? "Updated " + (updatedAt ? ago(updatedAt) : "")
      : "Waiting for the first render…"
  }
  setInterval(setStatus, 5000)

  function render(next){
    snapshot = next
    document.title = next.name + " · Underleaf preview"
    $("name").textContent = next.name
    $("pdf").hidden = !next.hasPdf
    if (next.updatedAt) updatedAt = next.updatedAt
    errorEl.textContent = next.status === "failed" && next.error ? next.error : ""
    errorEl.classList.toggle("show", next.status === "failed" && !!next.error)
    setStatus()
    if (next.status !== "ready" && !(next.status === "failed" && next.pages.length)) return
    $("empty").hidden = next.pages.length > 0
    const wanted = new Set(next.pages.map((p) => p.number))
    for (const [n, v] of views) if (!wanted.has(n)) { v.el.remove(); views.delete(n) }
    let previous = null
    for (const page of next.pages) {
      let view = views.get(page.number)
      if (!view) {
        const el = document.createElement("div"); el.className = "page"; el.id = "page-" + page.number
        const img = document.createElement("img"); img.alt = "Page " + page.number; img.decoding = "async"; img.loading = page.number > 3 ? "lazy" : "eager"
        const num = document.createElement("span"); num.className = "num"; num.textContent = page.number
        el.append(img, num)
        view = { el, img, hash: null }
        views.set(page.number, view)
      }
      if (previous ? previous.el.nextSibling !== view.el : pagesEl.firstElementChild !== view.el) (previous ? previous.el.after(view.el) : pagesEl.prepend(view.el))
      if (view.hash !== page.hash) {
        view.img.width = page.width; view.img.height = page.height
        const src = "page/" + page.number + ".png?h=" + page.hash
        if (view.hash === null) view.img.src = src
        else { const pre = new Image(); pre.onload = () => { view.img.src = src }; pre.src = src }
        view.hash = page.hash
      }
      previous = view
    }
    const changed = next.changed.filter((n) => views.has(n))
    for (const n of changed) { const el = views.get(n).el; el.classList.add("changed"); setTimeout(() => el.classList.remove("changed"), 60) }
    if (changed.length && $("follow").checked && next.revision > 1) {
      const el = views.get(changed[0]).el, r = el.getBoundingClientRect()
      const visible = r.bottom > 60 && r.top < innerHeight
      if (!visible) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })
    }
  }

  function connect(){
    const events = new EventSource("events")
    events.addEventListener("state", (e) => { online = true; render(JSON.parse(e.data)) })
    events.onopen = () => { online = true; setStatus() }
    events.onerror = () => { online = false; setStatus() }
  }
  connect()
})()
</script>
</body>
</html>
`

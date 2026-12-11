// Types into a running editor and reports keystroke latency and the hottest functions.
// bun scripts/perf/typing-profile.mjs <editor url> [keys=60] [--profile]
import { chromium } from "playwright"

const url = process.argv[2]
const keys = Number(process.argv[3] ?? 60)
const profile = process.argv.includes("--profile")
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
await page.goto(url)
await page.waitForSelector("[data-slate-editor]")
await page.waitForTimeout(2500)
// Put the caret in the middle of a paragraph that is on screen.
await page.evaluate(() => {
  const ed = document.querySelector("[data-slate-editor]")
  const ps = [...ed.querySelectorAll('[data-slate-node="element"]')].filter((e) => e.matches("p, [data-slate-type=p]") || e.tagName === "DIV").filter((e) => e.querySelector("[data-slate-string]") && e.textContent.length > 60)
  const target = ps[Math.floor(ps.length / 2)]
  target.scrollIntoView({ block: "center" })
  const leaf = [...target.querySelectorAll("[data-slate-string]")].pop()
  const range = document.createRange()
  range.setStart(leaf.firstChild, 5)
  range.collapse(true)
  const sel = getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
  ed.focus()
  window.__lat = []
  // Key down until the second frame after it (the edit is on screen), measured inside the page.
  document.addEventListener("keydown", () => {
    const t = performance.now()
    requestAnimationFrame(() => requestAnimationFrame(() => window.__lat.push(performance.now() - t)))
  }, true)
})
const cdp = await page.context().newCDPSession(page)
// Idle: how much of a second the main thread spends doing nothing the user asked for.
{
  await cdp.send("Profiler.enable")
  await cdp.send("Profiler.start")
  await page.waitForTimeout(2000)
  const { profile: idle } = await cdp.send("Profiler.stop")
  const byId = new Map(idle.nodes.map((n) => [n.id, n]))
  let busy = 0
  idle.samples.forEach((id, i) => {
    const name = byId.get(id).callFrame.functionName
    if (name !== "(idle)" && name !== "(program)") busy += idle.timeDeltas[i] ?? 0
  })
  console.log(`idle main-thread work: ${(busy / 2000 / 1000 * 100).toFixed(1)}% of a core`)
  if (profile) {
    await cdp.send("Profiler.enable")
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 })
    await cdp.send("Profiler.start")
  }
}
const samples = []
for (let i = 0; i < keys; i += 1) {
  await page.keyboard.type("ab"[i % 2])
  await page.waitForTimeout(80)
}
samples.push(...(await page.evaluate(() => window.__lat)))
const sorted = [...samples].sort((a, b) => a - b)
const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]
console.log(`keydown -> second frame: median ${q(0.5)} ms, p95 ${q(0.95)} ms, max ${sorted.at(-1)} ms (n=${keys})`)
const blocks = await page.evaluate(() => document.querySelectorAll('[data-slate-editor] > *').length)
console.log("top-level blocks in DOM:", blocks)
if (profile) {
  const { profile: p } = await cdp.send("Profiler.stop")
  const self = new Map()
  const byId = new Map(p.nodes.map((n) => [n.id, n]))
  const dt = p.timeDeltas
  p.samples.forEach((id, i) => {
    const n = byId.get(id)
    const f = n.callFrame
    const key = `${f.functionName || "(anon)"} ${f.url.split("/").slice(-1)[0]}:${f.lineNumber}`
    self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0))
  })
  const rows = [...self.entries()].filter(([k]) => !k.startsWith("(idle)") && !k.startsWith("(program)")).sort((a, b) => b[1] - a[1]).slice(0, 25)
  // Inclusive time by function: where a keystroke's work is rooted.
  const parent = new Map()
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  const inclusive = new Map()
  p.samples.forEach((id, i) => {
    const seen = new Set()
    for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
      const f = byId.get(cur).callFrame
      const key = `${f.functionName || "(anon)"} ${f.url.split("/").slice(-1)[0]}:${f.lineNumber}`
      if (seen.has(key)) continue
      seen.add(key)
      inclusive.set(key, (inclusive.get(key) ?? 0) + (dt[i] ?? 0))
    }
  })
  console.log("inclusive time (ms per keystroke):")
  for (const [k, us] of [...inclusive.entries()].filter(([k]) => !k.startsWith("(")).sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP ?? 30))) console.log(((us / 1000) / keys).toFixed(2).padStart(7), k)
  let total = 0
  p.samples.forEach((id, i) => {
    const name = byId.get(id).callFrame.functionName
    if (name !== "(idle)" && name !== "(program)") total += dt[i] ?? 0
  })
  console.log(`main-thread work: ${(total / 1000 / keys).toFixed(1)} ms per keystroke`)
  console.log("self time (ms per keystroke):")
  for (const [k, us] of rows) console.log(((us / 1000) / keys).toFixed(2).padStart(7), k)
}
await browser.close()

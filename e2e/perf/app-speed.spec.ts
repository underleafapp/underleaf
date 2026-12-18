import { _electron, expect } from "@playwright/test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test, h, p, withIds, type Node } from "../support/app"
import { setPanel } from "../support/layout"
import { longDocument } from "./long-document"

// How the app feels, measured in the real app: start, opening a long document, a key press and Enter
// in the middle of it, and scrolling through it. Not a pass/fail test: it prints numbers to compare
// before and after a change (`bun run perf:app`). Run each side on the same machine.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const electronPath = createRequire(import.meta.url)("electron") as unknown as string
const enginePath = process.env.E2E_ENGINE ?? path.join(root, "target/debug/underleaf-mcp")
const results: Record<string, string> = {}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const p90 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.9)]
const ms = (value: number) => `${value.toFixed(1)} ms`

/**
 * Opens the document as the app opens one, three times; done when the last page has appeared (polled
 * lightly, so the measuring doesn't slow the page down) and stayed for a second. The median.
 */
async function timeOpen(page: import("@playwright/test").Page, content: Node[]): Promise<number> {
  const opened: number[] = []
  for (let run = 0; run < 3; run++) {
    await page.goto("underleaf://localhost/")
    await page.waitForTimeout(500)
    const file = path.join(test.info().outputDir, `open-${run}.underleaf`)
    mkdirSync(path.dirname(file), { recursive: true })
    const now = new Date().toISOString()
    writeFileSync(file, JSON.stringify({ version: 2, schemaRevision: 2, id: crypto.randomUUID(), title: "Open", content: withIds(content), variables: [], publishing: {}, createdAt: now, updatedAt: now }))
    const started = Date.now()
    await page.goto(`underleaf://localhost/live/${encodeURIComponent(`file:${file}`)}`)
    let pages = 0
    let changed = Date.now()
    while (Date.now() - changed < 1000) {
      const count = await page.locator("[data-page-sheet]").count()
      if (count !== pages) {
        pages = count
        changed = Date.now()
      }
      await page.waitForTimeout(50)
    }
    opened.push(changed - started)
  }
  return median(opened)
}

test.describe.configure({ mode: "serial", timeout: 300_000 })

test.afterAll(() => {
  const lines = Object.entries(results).map(([name, value]) => `${name.padEnd(36)} ${value}`)
  process.stdout.write(`\nApp speed\n${lines.join("\n")}\n`)
  if (process.env.PERF_OUT) writeFileSync(process.env.PERF_OUT, JSON.stringify(results, null, 2))
})

test("start: launch to a document's editor", async () => {
  const times: number[] = []
  const firstWindow: number[] = []
  for (let run = 0; run < 5; run++) {
    const userData = mkdtempSync(path.join(tmpdir(), "underleaf-perf-"))
    const doc = path.join(userData, "start.underleaf")
    const now = new Date().toISOString()
    writeFileSync(doc, JSON.stringify({ version: 2, schemaRevision: 2, id: crypto.randomUUID(), title: "Start", content: [{ id: "a", type: "p", children: [{ text: "Hello" }] }], variables: [], publishing: {}, createdAt: now, updatedAt: now }))
    const started = Date.now()
    const app = await _electron.launch({
      executablePath: electronPath,
      args: [path.join(root, "apps/desktop")],
      env: { ...process.env, UNDERLEAF_PAGES: process.env.E2E_PAGES ?? path.join(root, "dist"), UNDERLEAF_ENGINE: enginePath, UNDERLEAF_USER_DATA: userData, UNDERLEAF_OPEN: doc, UNDERLEAF_NO_MARKETPLACE: "1", UNDERLEAF_NO_AUTO_UPDATE: "1", DO_NOT_TRACK: "1" },
    })
    const page = await app.firstWindow()
    firstWindow.push(Date.now() - started)
    await expect(page.locator('[data-slate-editor="true"][aria-label="Document editor"]')).toBeVisible({ timeout: 30_000 })
    await page.locator('[data-page-sheet="1"]').waitFor()
    times.push(Date.now() - started)
    await app.close().catch(() => undefined)
    rmSync(userData, { recursive: true, force: true })
  }
  results["start: first window (median)"] = ms(median(firstWindow))
  results["start: editor shown (median)"] = ms(median(times))
})

test("a long document: open, type, Enter, scroll", async ({ app, page }) => {
  const content = longDocument()
  results["open long doc: last page shown (median)"] = ms(await timeOpen(page, content))
  await app.open(content, "long.underleaf")
  results["long doc blocks / pages"] = `${content.length} / ${await page.locator("[data-page-sheet]").count()}`

  // Each key's time from the key event to the frame after it, as Chromium's event timing reports it
  // (rounded to 8 ms), and from keydown to the next animation frame's end, measured in the page.
  await page.evaluate(() => {
    const w = window as unknown as { __keys: number[]; __events: number[] }
    w.__keys = []
    w.__events = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.name === "keydown" || entry.name === "keypress" || entry.name === "beforeinput") w.__events.push(entry.duration)
    }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit)
    addEventListener("keydown", () => {
      const t = performance.now()
      requestAnimationFrame(() => setTimeout(() => w.__keys.push(performance.now() - t), 0))
    }, true)
  })
  const reset = () => page.evaluate(() => {
    const w = window as unknown as { __keys: number[]; __events: number[] }
    w.__keys = []
    w.__events = []
  })
  const read = () => page.evaluate(() => (window as unknown as { __keys: number[] }).__keys.slice())

  const ids = await app.editor.evaluate((editor) => [...editor.querySelectorAll("[data-block-id]")].filter((el) => el.tagName === "P" || el.getAttribute("data-slate-node") === "element").map((el) => el.getAttribute("data-block-id")!))
  const middle = await app.editor.evaluate((editor) => {
    const blocks = [...editor.querySelectorAll("p[data-block-id], div[data-block-id]")].filter((el) => (el as HTMLElement).innerText.startsWith("Paragraph 5."))
    return blocks[3]?.getAttribute("data-block-id") ?? null
  })
  expect(middle ?? ids[0]).toBeTruthy()
  await app.block(middle ?? ids[0]).scrollIntoViewIfNeeded()
  await app.clickEndOf(middle ?? ids[0])
  await app.idle()

  await reset()
  for (let i = 0; i < 60; i++) {
    await page.keyboard.type("x")
    await page.waitForTimeout(40)
  }
  await page.waitForTimeout(300)
  const keys = await read()
  results["key: to next frame (median)"] = ms(median(keys))
  results["key: to next frame (p90)"] = ms(p90(keys))
  await app.idle()

  await reset()
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Enter")
    await page.waitForTimeout(250)
  }
  const enters = await read()
  results["Enter: to next frame (median)"] = ms(median(enters))
  results["Enter: to next frame (p90)"] = ms(p90(enters))
  await app.idle()

  // Scroll from top to bottom as a wheel does, and count frames that took longer than a 60 Hz frame.
  const frames = await page.evaluate(async () => {
    const scroller = (() => {
      let el: HTMLElement | null = document.querySelector('[data-slate-editor="true"]')
      while (el && !(el.scrollHeight > el.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement
      return el ?? (document.scrollingElement as HTMLElement)
    })()
    scroller.scrollTop = 0
    await new Promise((r) => setTimeout(r, 300))
    const gaps: number[] = []
    let last = performance.now()
    let running = true
    const tick = (now: number) => {
      gaps.push(now - last)
      last = now
      if (running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    const end = scroller.scrollHeight - scroller.clientHeight
    while (scroller.scrollTop < end - 2) {
      scroller.scrollBy({ top: 120 })
      await new Promise((r) => requestAnimationFrame(() => r(null)))
    }
    running = false
    return gaps.slice(1)
  })
  results["scroll: frames"] = String(frames.length)
  results["scroll: frame time (median)"] = ms(median(frames))
  results["scroll: frame time (p90)"] = ms(p90(frames))
  results["scroll: frames over 33 ms"] = String(frames.filter((f) => f > 33).length)
  results["heap after (MB)"] = String(Math.round((await page.evaluate(() => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize)) / 1e6))
})

/**
 * Time from an action until the page has drawn its last frame for it: a frame loop runs from the action
 * on, and the action is done at the end of the last frame that took longer than 25 ms (or at the first
 * frame, when none did). Also the longest frame in that time, what a person feels as a stall.
 */
async function timeAction(page: import("@playwright/test").Page, action: () => Promise<void>, settleMs = 1500): Promise<{ done: number; longest: number }> {
  await page.evaluate((settle) => {
    const w = window as unknown as { __frames: Promise<{ done: number; longest: number }>; __start: number }
    w.__start = performance.now()
    w.__frames = new Promise((resolve) => {
      let last = w.__start
      let done = 0
      let longest = 0
      const tick = (now: number) => {
        const gap = now - last
        last = now
        if (done === 0 || gap > 25) done = Math.max(0, now - w.__start)
        longest = Math.max(longest, gap)
        if (now - w.__start < settle) requestAnimationFrame(tick)
        else resolve({ done, longest })
      }
      requestAnimationFrame(tick)
    })
  }, settleMs)
  await action()
  return page.evaluate(() => (window as unknown as { __frames: Promise<{ done: number; longest: number }> }).__frames)
}

test("a long document: everyday actions", async ({ app, page }) => {
  await app.open(longDocument(), "actions.underleaf")
  const middle = await app.editor.evaluate((editor) => [...editor.querySelectorAll("p[data-block-id], div[data-block-id]")].filter((el) => (el as HTMLElement).innerText.startsWith("Paragraph 5."))[3]!.getAttribute("data-block-id")!)
  await app.block(middle).scrollIntoViewIfNeeded()
  await app.clickEndOf(middle)
  await app.idle()
  const mod = process.platform === "darwin" ? "Meta" : "Control"
  const record = (name: string, values: Array<{ done: number; longest: number }>) => {
    results[`${name}: done (median)`] = ms(median(values.map((v) => v.done)))
    results[`${name}: longest frame (median)`] = ms(median(values.map((v) => v.longest)))
  }

  // A key, then a pause: the autosave runs in the pause.
  const pauses: Array<{ done: number; longest: number }> = []
  for (let i = 0; i < 5; i++) pauses.push(await timeAction(page, () => page.keyboard.type("s"), 1200))
  record("type a key and pause (autosave)", pauses)

  // The pointer moving down the page over a run of blocks, as when reaching for a block's handle.
  const box = (await app.block(middle).boundingBox())!
  const moves: Array<{ done: number; longest: number }> = []
  for (let i = 0; i < 3; i++) {
    moves.push(await timeAction(page, async () => {
      for (let step = 0; step < 30; step++) await page.mouse.move(box.x + 40, box.y - 300 + step * 20)
    }, 1500))
  }
  record("move the pointer over blocks", moves)

  const undos: Array<{ done: number; longest: number }> = []
  for (let i = 0; i < 5; i++) undos.push(await timeAction(page, () => page.keyboard.press(`${mod}+z`)))
  record("undo", undos)

  const panel = page.getByRole("button", { name: "Side panel" })
  const panels: Array<{ done: number; longest: number }> = []
  for (let i = 0; i < 4; i++) panels.push(await timeAction(page, () => panel.click(), 1500))
  record("open or close the side panel", panels)

  const zooms: Array<{ done: number; longest: number }> = []
  for (const name of ["Zoom in", "Zoom out", "Zoom in", "Zoom out"]) zooms.push(await timeAction(page, () => page.getByRole("button", { name }).click(), 1500))
  record("zoom in or out", zooms)

  await app.clickEndOf(middle)
  const selects: Array<{ done: number; longest: number }> = []
  for (let i = 0; i < 3; i++) {
    selects.push(await timeAction(page, () => page.keyboard.press(`${mod}+a`)))
    await app.clickEndOf(middle)
  }
  record("select all", selects)

  // Find: the bar opens, then each letter of the query finds and marks its matches.
  await app.clickEndOf(middle)
  const finds: Array<{ done: number; longest: number }> = []
  finds.push(await timeAction(page, () => page.keyboard.press(`${mod}+f`)))
  for (const letter of "fox") finds.push(await timeAction(page, () => page.keyboard.type(letter), 1500))
  results["find: open the bar"] = ms(finds[0].done)
  record("find: type a letter of the query", finds.slice(1))
  await page.keyboard.press("Escape")
})

test("a document of tables: open", async ({ page }) => {
  const cell = (text: string) => ({ type: "td", children: [p(text)] })
  const content: Node[] = []
  for (let n = 1; n <= 60; n++) {
    content.push(h(2, `Table ${n}`))
    content.push({ type: "table", children: Array.from({ length: 4 }, (_, r) => ({ type: "tr", children: Array.from({ length: 4 }, (_, c) => cell(`r${r} c${c}`)) })) } as Node)
  }
  results["open 60 tables: last page shown (median)"] = ms(await timeOpen(page, content))
})

test("a long agent reply: 1,000 messages of 2 KB", async ({ app, page }) => {
  await app.open([p("Start")], "Reply.underleaf")
  await setPanel(page, true)
  await page.getByRole("tab", { name: "Agent" }).click()
  const composer = page.getByRole("textbox", { name: /Message/ }).last()
  await composer.click()
  await page.keyboard.type("flood 1000")
  await page.evaluate(() => {
    const w = window as unknown as { __longest: number; __stop: boolean }
    w.__longest = 0
    w.__stop = false
    let last = performance.now()
    const tick = (now: number) => {
      w.__longest = Math.max(w.__longest, now - last)
      last = now
      if (!w.__stop) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const started = Date.now()
  await page.keyboard.press("Enter")
  await expect(page.getByText(/^Done/).first()).toBeVisible({ timeout: 280_000 })
  results["agent reply 1,000 x 2 KB: until done"] = ms(Date.now() - started)
  results["agent reply: longest frame"] = ms(await page.evaluate(() => {
    const w = window as unknown as { __longest: number; __stop: boolean }
    w.__stop = true
    return w.__longest
  }))
  results["agent reply: heap after (MB)"] = String(Math.round((await page.evaluate(() => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize)) / 1e6))
})

test("paste a 200 x 50 HTML table (10,000 cells)", async ({ app, page }) => {
  await app.open([p("Before")], "Paste.underleaf")
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  const started = Date.now()
  const handler = await page.evaluate(() => {
    const rows = Array.from({ length: 200 }, (_, r) => `<tr>${Array.from({ length: 50 }, (_, c) => `<td>r${r}c${c}</td>`).join("")}</tr>`).join("")
    const data = new DataTransfer()
    data.setData("text/html", `<table><tbody>${rows}</tbody></table>`)
    data.setData("text/plain", "table")
    const t = performance.now()
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    return performance.now() - t
  })
  await expect(app.editor.locator("table td").filter({ hasText: /^r199c49$/ })).toHaveCount(1, { timeout: 280_000 })
  results["paste 10,000-cell table: handler"] = ms(handler)
  results["paste 10,000-cell table: until shown"] = ms(Date.now() - started)
  await expect.poll(() => readFileSync(app.path, "utf8").includes("r199c49"), { timeout: 120_000 }).toBe(true)
  results["paste 10,000-cell table: until saved"] = ms(Date.now() - started)
})

test("open a 50 x 50 display matrix", async ({ app, page }) => {
  const rows = Array.from({ length: 50 }, (_, r) => Array.from({ length: 50 }, (_, c) => `a_{${r},${c}}`).join(" & ")).join(" \\\\ ")
  const times: number[] = []
  for (let run = 0; run < 3; run++) {
    await app.open([p("Start")], `warm-${run}.underleaf`)
    const started = Date.now()
    await app.open([p("Before"), { type: "equation", texExpression: `\\begin{pmatrix} ${rows} \\end{pmatrix}`, children: [{ text: "" }] } as Node, p("After")], `matrix-${run}.underleaf`)
    // Drawn and scaled to the text width.
    await page.waitForFunction(() => Boolean((document.querySelector(".katex-display") as HTMLElement | null)?.style.zoom))
    times.push(Date.now() - started)
  }
  results["open 50 x 50 matrix: drawn and fitted (median)"] = ms(median(times))
})

test("find: step through 22,000 matches", async ({ app, page }) => {
  await app.open(Array.from({ length: 1000 }, (_, i) => p(`${i}: ${"fox ".repeat(22)}`)), "Find.underleaf")
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  const mod = process.platform === "darwin" ? "Meta" : "Control"
  await page.keyboard.press(`${mod}+f`)
  const shown = await timeAction(page, () => page.keyboard.type("fox"), 4000)
  results["find 22,000 matches: query shown"] = ms(shown.done)
  const steps: Array<{ done: number; longest: number }> = []
  for (let i = 0; i < 6; i++) steps.push(await timeAction(page, () => page.keyboard.press("Enter"), 800))
  results["find 22,000 matches: next match (median)"] = ms(median(steps.map((s) => s.done)))
  results["find 22,000 matches: next match longest frame"] = ms(median(steps.map((s) => s.longest)))
  await expect(page.getByRole("search", { name: "Find in document" })).toContainText("7 of 22000")
})

test("export a long document as a PDF", async ({ app, page }) => {
  await app.open(longDocument(), "Export.underleaf")
  const doc = { ...(await app.saved()), path: app.path }
  const times: number[] = []
  let pages = 0
  for (let run = 0; run < 3; run++) {
    const started = Date.now()
    pages = await page.evaluate(async (doc) => {
      const bridge = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ token: string; pageCount: number }> } } }).__UNDERLEAF_APP__
      return (await bridge.pdf.render({ title: doc.title, document: doc, documentPath: doc.path })).pageCount
    }, doc)
    times.push(Date.now() - started)
  }
  results[`export PDF, ${pages} pages (median)`] = ms(median(times))
})

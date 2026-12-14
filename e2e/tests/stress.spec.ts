import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test, expect, p } from "../support/app"
import { layoutProblems, resetView, setPanel, zoomTo } from "../support/layout"

// Worst cases an agent (Gemini through Antigravity) wrote while stress testing every block: each test failed on 0.4.23.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const cli = process.env.UNDERLEAF_E2E_CLI ?? path.join(root, "target/debug/underleaf")

test.afterEach(async ({ page }) => resetView(page))

/** Writes Markdown into the open document through the command line, as an agent's tool call does. */
function write(file: string, markdown: string) {
  const target = { kind: "local", path: file }
  const read = execFileSync(cli, ["tool", "underleaf_read", "-"], { input: JSON.stringify({ action: "document_read", target }), cwd: path.dirname(file) }).toString()
  const revision = read.match(/"revision":\s*"([^"]+)"/)![1]
  execFileSync(cli, ["tool", "underleaf_apply", "-"], {
    input: JSON.stringify({ action: "operations", apiVersion: 1, target, expectedRevision: revision, operations: [{ name: "insertMarkdown", args: { markdown } }] }),
    cwd: path.dirname(file),
    stdio: "pipe",
  })
}

async function settle(page: import("@playwright/test").Page, where: string) {
  let problems: string[] = []
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(150)
    problems = await layoutProblems(page)
    if (problems.length === 0) return
  }
  expect(problems, `the pages ${where}`).toEqual([])
}

const LONG_H1 = "Exhaustive Typographic Stress Evaluation Across Primary Level-One Structural Headings Engineered Specifically to Exceed Standard Column Widths and Wrap Cleanly Across Three or More Lines"

test.describe("stress documents", () => {
  test.describe.configure({ timeout: 120_000 })

  test("a long title and section name keep the running header on one line", async ({ app, page }) => {
    await app.open({
      title: "Everything Torture Test With A Rather Long Document Title",
      content: [p("Start")],
      publishing: { header: true, headerSection: true },
    })
    write(app.path, `# ${LONG_H1}\n\n${"A paragraph that fills the page. ".repeat(60)}\n\n${"Another paragraph that fills the page. ".repeat(60)}`)
    await expect(page.locator("[data-page-sheet]")).not.toHaveCount(1, { timeout: 15_000 })
    await app.idle()
    const headers = page.locator("[data-page-sheet] > div").filter({ hasText: "Exhaustive Typographic" })
    await expect(headers.first()).toBeVisible()
    for (const header of await headers.all()) {
      const lines = await header.evaluate((box) => [...box.querySelectorAll("span")].map((span) => {
        const height = span.getBoundingClientRect().height
        const line = parseFloat(getComputedStyle(span).fontSize) * 1.2
        return Math.round(height / line)
      }))
      expect(lines.every((count) => count <= 1), `header lines ${lines.join(", ")}`).toBe(true)
    }
  })

  test("a nine-column table of long words stays inside the page", async ({ app, page }) => {
    await app.open([p("Start")])
    const head = "| Subsystem Identifier | Execution Topology | Memory Footprint | Throughput Rate | Tail Latency P99 | Error Budget | Retry Strategy | Persistence Layer | Observability Hooks |"
    const rule = `|${" --- |".repeat(9)}`
    const rows = Array.from({ length: 30 }, (_, i) => `| Row ${i}: Core Ingestion Pipeline | Distributed multi-shard worker pool | 4,096 MiB resident heap | 14,820 ops per sec | 12.4 ms under burst | 0.02% transient | Exponential backoff 3x | Write-ahead NVMe log | OpenTelemetrySpansAndStructuredEvents |`)
    write(app.path, ["# Wide tables", "", head, rule, ...rows].join("\n"))
    await expect(page.getByText("Row 29: Core Ingestion Pipeline")).toBeAttached({ timeout: 15_000 })
    await setPanel(page, false)
    for (const percent of [100, 67]) {
      await zoomTo(page, percent)
      await app.idle()
      const overflow = await page.evaluate(() => {
        const sheet = document.querySelector("[data-page-sheet]")!.getBoundingClientRect()
        const cells = [...document.querySelectorAll(".slate-table td, .slate-table th")]
        return cells.map((cell) => cell.getBoundingClientRect()).filter((rect) => rect.right > sheet.right + 1 || rect.left < sheet.left - 1).length
      })
      expect(overflow, `cells past the page's edge at ${percent}%`).toBe(0)
      await settle(page, `at ${percent}%`)
    }
  })

  test("a code block longer than a page, with lines that wrap, never runs over the gap between pages", async ({ app, page }) => {
    await app.open([p("Start")])
    const code = Array.from({ length: 140 }, (_, i) =>
      i % 7 === 3
        ? `    def register_sample_record_${i}(self, subsystem: str, topology: str, mem_mb: int, ops: float, p99_ms: float, extra_long_argument_name: str = "default") -> TortureMetricSample:`
        : `    value_${i} = compute(${i}, weight=${i * 3})`,
    ).join("\n")
    write(app.path, `# Code\n\n${"Some prose before the listing. ".repeat(20)}\n\n\`\`\`python\n${code}\n\`\`\`\n\nAfter the code.`)
    await expect(page.getByText("After the code.")).toBeVisible({ timeout: 15_000 })
    await setPanel(page, false)
    for (const percent of [100, 67, 125]) {
      await zoomTo(page, percent)
      await settle(page, `at ${percent}%`)
    }
  })

  test("footnote markers sit on their line, not above it", async ({ app, page }) => {
    await app.open([p("Start")])
    write(app.path, [
      "Some prose with inline math such as $\\sum_{k=1}^n k^2 = \\frac{n(n+1)(2n+1)}{6}$, and footnote markers[^a] directly within running text with several words that wrap onto another line of the page so the second marker[^b] lands mid paragraph.",
      "",
      "[^a]: The first note.",
      "[^b]: The second note.",
    ].join("\n"))
    const markers = page.locator('[data-slate-editor] sup')
    await expect(markers).toHaveCount(2, { timeout: 15_000 })
    await app.idle()
    for (const marker of await markers.all()) {
      const { raise, size, gap } = await marker.evaluate((sup) => {
        // Compare the marker's digit with the text just before it on the same line.
        const digit = sup.querySelector("button") ?? sup
        const glyph = document.createRange()
        glyph.selectNodeContents(digit)
        const mark = [...glyph.getClientRects()].find((rect) => rect.width > 0) ?? digit.getBoundingClientRect()
        const range = document.createRange()
        let before = sup.previousSibling
        while (before && !(before.textContent ?? "").trim()) before = before.previousSibling
        const text = before!.lastChild ?? before!
        const node = text.nodeType === Node.TEXT_NODE ? text : (text as Element).querySelector("*")?.firstChild ?? text.firstChild!
        const length = (node.textContent ?? "").length
        range.setStart(node, Math.max(0, length - 1))
        range.setEnd(node, length)
        const rects = range.getClientRects()
        const word = rects[rects.length - 1]!
        return { raise: word.bottom - mark.bottom, size: word.height, gap: mark.left - word.right }
      })
      // A superscript stands up to about half its line above the baseline, never a whole line.
      expect(raise, `marker raised ${raise}px for text ${size}px tall`).toBeLessThan(size * 0.5)
      expect(raise).toBeGreaterThan(0)
      console.log(`footnote marker: raised ${raise}, gap ${gap}, text ${size}`)
      // And it stands right after its word, as a superscript does.
      expect(gap, "space between the word and its marker").toBeLessThan(size * 0.2)
    }
  })
})

test.describe("the torture document: every block at its worst", () => {
  test.describe.configure({ timeout: 240_000 })

  async function openTorture(app: import("../support/app").App, page: import("@playwright/test").Page) {
    await app.open({ title: "Everything Torture Test", content: [p("Start")], publishing: { header: true, headerSection: true, headingNumbering: "1.1" } })
    write(app.path, readFileSync(path.join(root, "e2e/fixtures/torture.md"), "utf8"))
    await expect(page.getByText("Terminal output").first()).toBeAttached({ timeout: 30_000 })
    await app.idle()
  }

  test("every page is clean at every zoom, in both themes and with the panel on either side", async ({ app, page }) => {
    await openTorture(app, page)
    await setPanel(page, false)
    for (const percent of [100, 50, 67, 125, 200]) {
      await zoomTo(page, percent)
      await settle(page, `at ${percent}%`)
    }
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    await settle(page, "in the dark theme")
    await page.evaluate(() => document.documentElement.classList.remove("dark"))
    await page.getByRole("button", { name: /^Zoom \d+%/ }).first().click()
    await setPanel(page, true)
    await settle(page, "with the side panel open")
  })

  test("the PDF has the editor's pages", async ({ app, page }) => {
    await openTorture(app, page)
    const pages = await page.locator("[data-page-sheet]").count()
    expect(pages).toBeGreaterThan(8)
    const started = Date.now()
    const rendered = await page.evaluate(async (doc) => {
      const bridge = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ token: string; pageCount: number }> } } }).__UNDERLEAF_APP__
      const result = await bridge.pdf.render({ title: doc.title, document: doc, documentPath: doc.path })
      return result
    }, { ...(await app.saved()), path: app.path })
    const took = Date.now() - started
    console.log(`editor ${pages} pages, pdf ${rendered.pageCount} in ${took} ms`)
    expect(rendered.pageCount).toBe(pages)
  })
})

test("the PDF shows no page-break marker", async ({ app, page }) => {
  await app.open([p("Before the break"), { type: "pagebreak", children: [{ text: "" }] }, p("After the break")])
  await expect(page.getByText("Page break", { exact: true }).first()).toBeVisible()
  // The window the app prints from, as it lays the document out.
  await page.goto(`underleaf://localhost/live/${encodeURIComponent(`file:${app.path}`)}?print=check`)
  await expect(page.getByText("After the break")).toBeVisible()
  expect(await page.getByText("Page break", { exact: true }).evaluateAll((labels) => labels.filter((label) => !label.closest(".sr-only") && label.checkVisibility()).length)).toBe(0)
  await page.goto(`underleaf://localhost/live/${encodeURIComponent(`file:${app.path}`)}`)
  await expect(app.editor).toBeVisible()
})

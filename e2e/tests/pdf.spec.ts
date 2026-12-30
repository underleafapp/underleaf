import { execFileSync } from "node:child_process"
import { inflateSync } from "node:zlib"
import { chmodSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test, expect, p, h } from "../support/app"

test("Export makes a PDF with the same pages as the editor", async ({ app, page }) => {
  test.setTimeout(120_000)
  const body = Array.from({ length: 40 }, (_, i) => p(`Paragraph ${i}. ${"Words that fill the line and wrap onto the next one. ".repeat(4)}`))
  await app.openPages({ title: "Pages", content: [h(1, "A long document"), ...body] })
  const pages = await page.locator("[data-page-sheet]").count()
  expect(pages).toBeGreaterThan(1)
  for (const file of readdirSync(app.pdfDir)) rmSync(path.join(app.pdfDir, file))

  const rendered = await page.evaluate(async (doc) => {
    const bridge = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ token: string; pageCount: number; byteLength: number }>; save(t: string): Promise<boolean> } } }).__UNDERLEAF_APP__
    const result = await bridge.pdf.render({ title: doc.title, document: doc, documentPath: doc.path })
    await bridge.pdf.save(result.token)
    return result
  }, { ...(await app.saved()), path: app.path })
  expect(rendered.pageCount).toBe(pages)

  const [file] = readdirSync(app.pdfDir)
  const pdf = readFileSync(path.join(app.pdfDir, file)).toString("latin1")
  expect(pdf.startsWith("%PDF-")).toBe(true)
  expect(pdf.match(/\/Type\s*\/Page(?![s\w])/g)?.length).toBe(pages)
  // The PDF is titled after the document, not the app.
  expect(pdf).toContain("/Title (Pages)")
})

test("The command line prints the same pages headless, while the app is open", async ({ app, page }, testInfo) => {
  test.setTimeout(120_000)
  const body = Array.from({ length: 40 }, (_, i) => p(`Paragraph ${i}. ${"Words that fill the line and wrap onto the next one. ".repeat(4)}`))
  await app.openPages({ title: "Headless", content: [h(1, "Printed from the command line"), ...body] })
  const pages = await page.locator("[data-page-sheet]").count()
  expect(pages).toBeGreaterThan(1)
  await app.saved()

  // `underleaf export` starts the app from source for one document (UNDERLEAF_APP), as it starts an installed one.
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
  const electron = createRequire(import.meta.url)("electron") as unknown as string
  const launcher = testInfo.outputPath("underleaf-app.sh")
  writeFileSync(launcher, `#!/bin/sh\nexec "${electron}" "${path.join(root, "apps/desktop")}" "$@"\n`)
  chmodSync(launcher, 0o755)
  const output = testInfo.outputPath("headless.pdf")
  const said = execFileSync(path.join(root, "target/debug/underleaf"), ["export", app.path, "--out", output], {
    env: {
      ...process.env,
      UNDERLEAF_APP: launcher,
      UNDERLEAF_PAGES: process.env.E2E_PAGES ?? path.join(root, "dist"),
      UNDERLEAF_ENGINE: process.env.E2E_ENGINE ?? path.join(root, "target/debug/underleaf-mcp"),
      DISPLAY: "",
    },
    encoding: "utf8",
    timeout: 90_000,
  })
  expect(said).toContain(`(${pages} pages)`)
  const pdf = readFileSync(output).toString("latin1")
  expect(pdf.startsWith("%PDF-")).toBe(true)
  expect(pdf.match(/\/Type\s*\/Page(?![s\w])/g)?.length).toBe(pages)
  expect(pdf).toContain("/Title (Headless)")
})

/** The text each page of a PDF draws (Chromium writes one content stream per page). */
function pageTexts(pdf: Buffer): string[] {
  const texts: string[] = []
  const source = pdf.toString("latin1")
  const streams = /<<([^>]*?(?:<<[^>]*>>[^>]*?)*)>>\s*stream\r?\n/g
  let match: RegExpExecArray | null
  while ((match = streams.exec(source))) {
    const start = match.index + match[0].length
    const end = source.indexOf("endstream", start)
    const raw = pdf.subarray(start, end)
    let body: string
    try { body = (/FlateDecode/.test(match[1]!) ? inflateSync(raw) : raw).toString("latin1") } catch { continue }
    if (/\bBT\b/.test(body) && /\bTf\b/.test(body) && /\bET\b/.test(body)) texts.push(body)
  }
  return texts
}

test("A cover page, page breaks and chapters print every page's text", async ({ app, page }) => {
  test.setTimeout(120_000)
  const filler = (n: number) => Array.from({ length: n }, (_, i) => p(`Line ${i}. ${"Words that fill the line and wrap onto the next one. ".repeat(3)}`))
  await app.openPages({
    title: "Covered",
    publishing: { coverPage: { enabled: true, title: "Covered" }, chapterBreaks: true },
    content: [h(1, "Introduction"), ...filler(4), { type: "pagebreak", children: [{ text: "" }] }, p("After the break"), ...filler(4), h(1, "Second chapter"), ...filler(30)],
  })
  const pages = await page.locator("[data-page-sheet]").count()
  expect(pages).toBeGreaterThanOrEqual(5)
  for (const file of readdirSync(app.pdfDir)) rmSync(path.join(app.pdfDir, file))
  await page.evaluate(async (doc) => {
    const bridge = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ token: string }>; save(t: string): Promise<boolean> } } }).__UNDERLEAF_APP__
    const result = await bridge.pdf.render({ title: doc.title, document: doc, documentPath: doc.path })
    await bridge.pdf.save(result.token)
  }, { ...(await app.saved()), path: app.path })
  const [file] = readdirSync(app.pdfDir)
  const texts = pageTexts(readFileSync(path.join(app.pdfDir, file)))
  expect(texts).toHaveLength(pages)
  // Every body page shows its text, not only its page number (a forced break inside a page's copy left it blank).
  texts.slice(1).forEach((text, index) => expect((text.match(/T[Jj]\b/g) ?? []).length, `page ${index + 2}`).toBeGreaterThan(3))
})

test("A paragraph many pages long prints on every page", async ({ app, page }) => {
  test.setTimeout(120_000)
  // Each page's copy keeps the paragraph only up to a page below it (src/lib/print-trim.ts).
  const words = Array.from({ length: 4000 }, (_, i) => ["alpha", "beta", "gamma", "delta", "lorem", "ipsum"][(i * 7) % 6]).join(" ")
  await app.openPages({ title: "Tall", content: [h(1, "One long paragraph"), p(words)] })
  const pages = await page.locator("[data-page-sheet]").count()
  expect(pages).toBeGreaterThanOrEqual(5)
  for (const file of readdirSync(app.pdfDir)) rmSync(path.join(app.pdfDir, file))
  const rendered = await page.evaluate(async (doc) => {
    const bridge = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ token: string; pageCount: number }>; save(t: string): Promise<boolean> } } }).__UNDERLEAF_APP__
    const result = await bridge.pdf.render({ title: doc.title, document: doc, documentPath: doc.path })
    await bridge.pdf.save(result.token)
    return result
  }, { ...(await app.saved()), path: app.path })
  expect(rendered.pageCount).toBe(pages)
  const [file] = readdirSync(app.pdfDir)
  const texts = pageTexts(readFileSync(path.join(app.pdfDir, file)))
  expect(texts).toHaveLength(pages)
  texts.slice(0, -1).forEach((text, index) => expect((text.match(/T[Jj]\b/g) ?? []).length, `page ${index + 1}`).toBeGreaterThan(20))
})

async function printFile(app: { saved(): Promise<Record<string, unknown>>; path: string; pdfDir: string }, page: import("@playwright/test").Page): Promise<string> {
  for (const file of readdirSync(app.pdfDir)) rmSync(path.join(app.pdfDir, file))
  await page.evaluate(async (doc) => {
    const bridge = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ token: string }>; save(t: string): Promise<boolean> } } }).__UNDERLEAF_APP__
    const result = await bridge.pdf.render({ title: doc.title, document: doc, documentPath: doc.path })
    await bridge.pdf.save(result.token)
  }, { ...(await app.saved()), path: app.path })
  const [file] = readdirSync(app.pdfDir)
  return path.join(app.pdfDir, file)
}

/** Prints the open document through the app and returns its text, page by page (poppler's pdftotext). */
async function printedText(app: Parameters<typeof printFile>[0], page: import("@playwright/test").Page): Promise<string[]> {
  return execFileSync("pdftotext", ["-layout", await printFile(app, page), "-"], { encoding: "utf8" }).split("\f").filter((text) => text.trim() !== "")
}

test("Print waits for graph samples and CSL citation formatting", async ({ app, page }) => {
  const empty = [{ text: "" }]
  const entry = { type: "book", authors: ["Smith, Jane"], year: 2020 }
  await app.openPages([
    { type: "p", children: [{ text: "See " }, { type: "cite", keys: ["first"], children: empty }, { text: " and " }, { type: "cite", keys: ["second"], children: empty }] },
    { type: "plot", title: "Pendulum trace", functions: [{ expression: "sin(x)" }], xAxisLabel: "Time in seconds", children: empty },
    { type: "bibliography", style: "apa", entries: [{ ...entry, key: "first", title: "Applied motion" }, { ...entry, key: "second", title: "Periodic motion" }], children: empty },
  ])
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const pdf = await getDocument({ data: new Uint8Array(readFileSync(await printFile(app, page))) }).promise
  try {
    const { items } = await (await pdf.getPage(1)).getTextContent()
    const text = items.flatMap((item) => "str" in item ? [item.str] : []).join(" ").replace(/\s+/g, " ")
    expect(text).toMatch(/\(Smith, 2020a\).*\(Smith, 2020b\)/)
    expect(text).toContain("Applied motion")
    expect(text).toContain("Time in seconds")
  } finally {
    await pdf.destroy()
  }
})

// GitHub issue 137: what fell at a page's foot was pushed out of the page's box by print and never printed.
test("Every line at every page break prints, once", async ({ app, page }) => {
  test.setTimeout(120_000)
  await app.openPages({ title: "Plain", content: [h(1, "Plain"), ...Array.from({ length: 300 }, (_, i) => p(`paraL${String(i).padStart(3, "0")} lorem ipsum dolor sit amet consectetur.`))] })
  const text = (await printedText(app, page)).join("\n")
  const found = text.match(/paraL\d{3}/g) ?? []
  expect(new Set(found).size).toBe(300)
  expect(found).toHaveLength(300)
})

test("A code block after a heading prints all its lines", async ({ app, page }) => {
  test.setTimeout(120_000)
  const lines = Array.from({ length: 80 }, (_, i) => ({ type: "code_line", children: [{ text: `x_${i} = ${i}` }] }))
  await app.openPages({ title: "Code", content: [h(1, "Heading"), { type: "code_block", lang: "python", children: lines }] })
  const found = (await printedText(app, page)).join("\n").match(/x_\d+/g) ?? []
  expect(new Set(found).size).toBe(80)
})

test("A long table repeats its header row on each page", async ({ app, page }) => {
  test.setTimeout(120_000)
  const cell = (type: string, text: string) => ({ type, children: [p(text)] })
  const rows = [{ type: "tr", children: [cell("th", "Colname"), cell("th", "Valuename")] }, ...Array.from({ length: 120 }, (_, i) => ({ type: "tr", children: [cell("td", `row${i}`), cell("td", `${i * 3}`)] }))]
  await app.openPages({ title: "Table", content: [h(1, "Results"), { type: "table", children: rows }] })
  const pages = await printedText(app, page)
  expect(pages.length).toBeGreaterThan(2)
  pages.forEach((text, index) => expect(text, `page ${index + 1}`).toContain("Colname"))
  const found = pages.join("\n").match(/row\d+/g) ?? []
  expect(new Set(found).size).toBe(120)
})

test("A full-width image that needs a new page keeps its print margin", async ({ app, page }) => {
  const url = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 600
    return canvas.toDataURL()
  })
  const image = (id: string) => ({ id, type: "img", url, width: "100%", children: [{ text: "" }] })
  await app.openPages([image("first"), image("second"), { ...p("Health"), indent: 1, listStyleType: "disc", id: "care" }])
  const positions = await page.evaluate(async (doc) => {
    type Position = { blockId: string; page: number; top: number; height: number }
    const bridge = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ layout: { positions: Position[] } }> } } }).__UNDERLEAF_APP__
    const result = await bridge.pdf.render({ title: doc.title, document: doc, documentPath: doc.path, previewPage: 2 })
    return result.layout.positions
  }, { ...(await app.saved()), path: app.path })
  const second = positions.find(item => item.blockId === "second")!
  expect(second.page).toBe(2)
  expect(second.top).toBeGreaterThanOrEqual(94) // 25 mm at 96 dpi, rounded down
  const care = positions.find(item => item.blockId === "care")!
  expect(care.page).toBe(2)
  expect(care.top).toBeGreaterThanOrEqual(second.top + second.height - 1)
})

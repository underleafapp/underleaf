import { readdirSync, readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { test, expect, p, h } from "../support/app"

test("Export makes a PDF with the same pages as the editor", async ({ app, page }) => {
  test.setTimeout(120_000)
  const body = Array.from({ length: 40 }, (_, i) => p(`Paragraph ${i}. ${"Words that fill the line and wrap onto the next one. ".repeat(4)}`))
  await app.open({ title: "Pages", content: [h(1, "A long document"), ...body] })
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
})

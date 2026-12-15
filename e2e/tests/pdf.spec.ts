import { execFileSync } from "node:child_process"
import { chmodSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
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
  // The PDF is titled after the document, not the app.
  expect(pdf).toContain("/Title (Pages)")
})

test("The command line prints the same pages headless, while the app is open", async ({ app, page }, testInfo) => {
  test.setTimeout(120_000)
  const body = Array.from({ length: 40 }, (_, i) => p(`Paragraph ${i}. ${"Words that fill the line and wrap onto the next one. ".repeat(4)}`))
  await app.open({ title: "Headless", content: [h(1, "Printed from the command line"), ...body] })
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

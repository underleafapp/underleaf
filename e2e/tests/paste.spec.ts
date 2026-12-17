import type { Page } from "@playwright/test"
import { test, expect, p, h, textOf } from "../support/app"

// Pastes that lost structure or landed in the wrong place (GitHub issue 140).

async function paste(page: Page, data: Record<string, string>) {
  await page.evaluate((entries) => {
    const transfer = new DataTransfer()
    for (const [type, value] of Object.entries(entries)) transfer.setData(type, value)
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }))
  }, data)
}

test("Markdown pasted into a table cell stays in that cell, whole", async ({ app, page }) => {
  await app.open([{ type: "table", children: [{ type: "tr", children: [{ type: "td", children: [p("a")] }, { type: "td", children: [p("b")] }] }] }, p("after")])
  const saved = await app.saved()
  const cellParagraph = (saved.content[0].children as { children: { children: { id: string }[] }[] }[])[0].children[0].children[0]
  await app.clickEndOf(cellParagraph.id)
  await paste(page, { "text/plain": "- one\n- two\n- three" })
  await app.idle()
  const table = (await app.saved()).content[0] as { children: { children: unknown[] }[] }
  const cells = table.children[0].children.map((cell) => textOf(cell as never))
  expect(cells[0]).toContain("one")
  expect(cells[0]).toContain("three")
  expect(cells[1]).toBe("b")
})

test("Markdown pasted inside a heading goes in at the caret", async ({ app, page }) => {
  await app.open([h(1, "HeadTail"), p("after")])
  const [heading] = (await app.saved()).content
  await app.clickEndOf(heading.id)
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft")
  await paste(page, { "text/plain": "## Inner\n\n- x\n- y" })
  await app.idle()
  const texts = (await app.saved()).content.map(textOf).filter(Boolean)
  expect(texts.slice(0, 5)).toEqual(["Head", "Inner", "x", "y", "Tail"])
})

test("rich HTML with code keeps its links and headings", async ({ app, page }) => {
  await app.open([p("")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await paste(page, {
    "text/plain": "Install\n\nSee docs.\n\nnpm i x",
    "text/html": '<h2>Install</h2><p>See <a href="https://example.com/docs">docs</a>.</p><pre><code>npm i x</code></pre>',
  })
  await app.idle()
  const saved = JSON.stringify((await app.saved()).content)
  expect(saved).toContain('"type":"h2"')
  expect(saved).toContain("https://example.com/docs")
})

test("Word lists paste as lists, without typed bullets", async ({ app, page }) => {
  await app.open([p("")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await paste(page, {
    "text/plain": "·  First\n·  Second",
    "text/html": `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><p class=MsoListParagraphCxSpFirst style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;</span></span>First</p><p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;</span></span>Second</p></body></html>`,
  })
  await app.idle()
  const content = (await app.saved()).content
  const saved = JSON.stringify(content)
  expect(saved).not.toContain("·")
  expect(saved).toMatch(/"listStyleType":"disc"|"type":"ul"/)
  expect(content.map(textOf).filter(Boolean)).toEqual(["First", "Second"])
})

test("an RTF-only clipboard pastes its text", async ({ app, page }) => {
  await app.open([p("")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await paste(page, { "text/rtf": "{\\rtf1\\ansi{\\fonttbl{\\f0 Helvetica;}}\\f0 From RTF\\par}" })
  await app.idle()
  expect((await app.saved()).content.map(textOf).join("")).toContain("From RTF")
})

const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

test("a data: picture in pasted HTML is stored beside the document, not in it", async ({ app, page }) => {
  await app.open([p("")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await paste(page, {
    "text/plain": "Look",
    "text/html": `<p>Look</p><img src="data:image/png;base64,${PNG_1PX}" alt="dot">`,
  })
  await expect.poll(async () => {
    const saved = JSON.stringify((await app.saved()).content)
    return saved.includes('"type":"img"') && !saved.includes("data:image")
  }, { timeout: 10_000 }).toBe(true)
  expect(JSON.stringify((await app.saved()).content)).toMatch(/\.assets\/[^"]+\.png/)
})

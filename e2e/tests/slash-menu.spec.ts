import { test, expect, p, textOf, type App, type SavedDocument } from "../support/app"

/**
 * Every item in the slash menu, picked by its full name in an empty paragraph between two others.
 * `text`: a block you type into: the caret must be inside it, visible, and typing must land there.
 * `void`: a block with nothing to type into (a figure, a record block): the caret must wait, visible,
 *   in an empty paragraph right after it, so the next keystroke is never lost.
 * `dialog`: the block opens a field to fill in (TeX, a reference picker); that field has focus, and
 *   Escape gives the caret back to the page.
 */
type Kind = "text" | "void" | "dialog"
interface Item { label: string; type: string; kind: Kind; check?: (block: Record<string, unknown>) => void }

const ITEMS: Item[] = [
  { label: "Text", type: "p", kind: "text" },
  { label: "Heading 1", type: "h1", kind: "text" },
  { label: "Heading 2", type: "h2", kind: "text" },
  { label: "Heading 3", type: "h3", kind: "text" },
  { label: "Bulleted list", type: "p", kind: "text", check: (b) => expect(b.listStyleType).toBe("disc") },
  { label: "Numbered list", type: "p", kind: "text", check: (b) => expect(b.listStyleType).toBe("decimal") },
  { label: "Quote", type: "blockquote", kind: "text" },
  { label: "Callout", type: "callout", kind: "text" },
  { label: "Code block", type: "code_block", kind: "text" },
  { label: "Table", type: "table", kind: "text" },
  { label: "Theorem", type: "theorem", kind: "text", check: (b) => expect(b.kind).toBe("theorem") },
  { label: "Lemma", type: "theorem", kind: "text", check: (b) => expect(b.kind).toBe("lemma") },
  { label: "Proof", type: "theorem", kind: "text", check: (b) => expect(b.kind).toBe("proof") },
  { label: "Definition", type: "theorem", kind: "text", check: (b) => expect(b.kind).toBe("definition") },
  { label: "Side by side", type: "column_group", kind: "text" },
  { label: "Divider", type: "hr", kind: "void" },
  { label: "Image", type: "placeholder", kind: "void" },
  { label: "Diagram", type: "mermaid", kind: "void" },
  { label: "Chart", type: "barchart", kind: "void" },
  { label: "Graph", type: "plot", kind: "void" },
  { label: "Terminal output", type: "terminal", kind: "void" },
  { label: "Drawing", type: "drawing", kind: "void" },
  { label: "Problem", type: "entry", kind: "void" },
  { label: "Key figures", type: "entry", kind: "void" },
  { label: "Timeline", type: "entry", kind: "void" },
  { label: "Memo header", type: "entry", kind: "void" },
  { label: "Signatures", type: "entry", kind: "void" },
  { label: "Bibliography", type: "bibliography", kind: "void" },
  { label: "Table of contents", type: "toc", kind: "void" },
  { label: "New page", type: "pagebreak", kind: "void" },
  { label: "Equation", type: "equation", kind: "dialog" },
]

const MARK = "Qz"

/** Nothing of the command ("/", the filter text) may be left in the document. */
function expectNoCommandText(doc: SavedDocument, label: string): void {
  const all = doc.content.map(textOf).join("\n")
  expect(all, "the slash command must not stay in the text").not.toContain("/")
  expect(all.toLowerCase(), "the filter text must not be typed into the block").not.toContain(label.toLowerCase())
}

async function insert(app: App, label: string): Promise<{ before: SavedDocument; ids: string[] }> {
  await app.open([p("Before"), p(""), p("After")])
  const before = await app.saved()
  const ids = before.content.map((b) => b.id)
  await app.clickEndOf(ids[1])
  await app.expectCaretVisible("in the empty paragraph")
  await app.slash(label)
  return { before, ids }
}

for (const item of ITEMS) {
  test(`slash ${item.label}`, async ({ app, page }) => {
    const { before, ids } = await insert(app, item.label)
    await expect(page.getByRole("listbox")).toHaveCount(0)
    const inserted = await app.saved()
    expectNoCommandText(inserted, item.label)
    const types = inserted.content.map((b) => b.type)
    const at = types.indexOf(item.type, item.type === "p" ? 1 : 0)
    expect(at, `a ${item.type} block in ${types.join(", ")}`).toBeGreaterThanOrEqual(0)
    const block = inserted.content[at]
    item.check?.(block)
    expect(inserted.content[0].id, "the paragraph before stays").toBe(ids[0])
    expect(textOf(inserted.content.at(-1)), "the paragraph after stays").toBe("After")

    if (item.kind === "dialog") {
      const tag = await page.evaluate(() => document.activeElement?.tagName)
      expect(["INPUT", "TEXTAREA"], "the block's field has focus").toContain(tag)
      await page.keyboard.type("x^2")
      await page.keyboard.press("Escape")
      await app.expectCaretVisible("after closing the block's field")
    } else {
      await app.expectCaretVisible("right after inserting")
      const caret = await app.caret()
      if (item.kind === "text") expect(caret.blockId, "the caret is in the new block").toBe(block.id)
      await page.keyboard.type(MARK)
      const typed = await app.saved()
      const where = typed.content.find((b) => textOf(b).includes(MARK))
      expect(where, "what is typed next is kept").toBeTruthy()
      if (item.kind === "text") expect(where!.id).toBe(block.id)
      else expect(typed.content.indexOf(where!), "typing goes to the paragraph after the block").toBe(typed.content.findIndex((b) => b.id === block.id) + 1)
      await app.expectCaretVisible("after typing")
    }

    // Undo takes it all back, redo brings it again.
    const after = await app.saved()
    for (let i = 0; i < 8; i++) {
      const now = await app.saved()
      if (JSON.stringify(now.content.map(textOf)) === JSON.stringify(before.content.map(textOf)) && now.content.every((b) => b.type === "p" && !b.listStyleType)) break
      await page.keyboard.press("ControlOrMeta+z")
    }
    const undone = await app.saved()
    expect(undone.content.map((b) => b.type), "undo returns to three paragraphs").toEqual(["p", "p", "p"])
    expect(undone.content.map(textOf)).toEqual(["Before", "", "After"])
    for (let i = 0; i < 8; i++) {
      const now = await app.saved()
      const shape = (doc: SavedDocument) => JSON.stringify(doc.content.map((b) => [b.type, textOf(b)]))
      if (shape(now) === shape(after)) break
      await page.keyboard.press("ControlOrMeta+Shift+z")
    }
    const redone = await app.saved()
    expect(redone.content.map((b) => b.type), "redo brings the block back").toEqual(after.content.map((b) => b.type))
  })
}

test("slash menu filters, scrolls with arrows and closes with Escape leaving the text", async ({ app, page }) => {
  await app.open([p("Hello ")])
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  await page.keyboard.type("/")
  await expect(page.getByRole("option").first()).toBeVisible()
  const all = await page.getByRole("option").count()
  await page.keyboard.type("head")
  await expect.poll(() => page.getByRole("option").count()).toBeLessThan(all)
  await expect(page.getByRole("option").first()).toContainText("Heading")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await app.expectCaretVisible("after Escape")
  const saved = await app.saved()
  expect(textOf(saved.content[0])).toBe("Hello /head")
  expect(saved.content[0].type).toBe("p")
})

test("a filter with no match shows an empty menu, and Backspace past the slash closes it", async ({ app, page }) => {
  await app.open([p("")])
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  await page.keyboard.type("/zzzzqqq")
  await expect(page.getByText("No matching blocks")).toBeVisible()
  for (let i = 0; i < 8; i++) await page.keyboard.press("Backspace")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await app.expectCaretVisible()
  expect(textOf((await app.saved()).content[0])).toBe("")
})

test("the slash menu in a table cell offers only what fits in a cell", async ({ app, page }) => {
  await app.open([p("")])
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  await app.slash("Table")
  await page.keyboard.type("/")
  await expect(page.getByRole("option").first()).toBeVisible()
  await expect(page.getByRole("option", { name: "Code block" })).toHaveCount(0)
  await expect(page.getByRole("option", { name: "Heading 1" })).toHaveCount(1)
  await page.keyboard.press("Escape")
})

test("a bare slash abandoned by clicking elsewhere leaves nothing behind", async ({ app, page }) => {
  await app.open([p("Before"), p(""), p("After")])
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.clickEndOf(ids[1])
  await page.keyboard.type("/")
  await expect(page.getByRole("listbox")).toHaveCount(1)
  await app.clickEndOf(ids[0])
  await expect(page.getByRole("listbox")).toHaveCount(0)
  const saved = await app.saved()
  expect(saved.content.map(textOf), "no stray slash").toEqual(["Before", "", "After"])
})

test("a slash with a query typed after it stays as text when abandoned", async ({ app, page }) => {
  await app.open([p("Before"), p(""), p("After")])
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.clickEndOf(ids[1])
  await page.keyboard.type("/and")
  await app.clickEndOf(ids[0])
  await expect(page.getByRole("listbox")).toHaveCount(0)
  expect((await app.saved()).content.map(textOf)).toEqual(["Before", "/and", "After"])
})

/** Rows drawn in the menu's highlight color. */
const highlightedRows = (page: import("@playwright/test").Page) =>
  page.getByRole("option").evaluateAll((rows) => {
    const plain = getComputedStyle(rows.find((row) => !row.hasAttribute("data-highlighted"))!).backgroundColor
    return rows.filter((row) => getComputedStyle(row).backgroundColor !== plain).map((row) => row.textContent?.trim())
  })

test("the slash menu has one highlight: a still pointer under it doesn't add one, moving it moves the highlight, and the arrows take it over", async ({ app, page }) => {
  await app.open([p("")])
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  await page.keyboard.type("/")
  const numbered = page.getByRole("option", { name: "Numbered list" })
  await expect(numbered).toBeVisible()
  // The pointer goes where the menu will be, then the menu opens again under it without the pointer moving.
  const box = (await numbered.boundingBox())!
  await page.keyboard.press("Escape")
  await page.keyboard.press("Backspace")
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.keyboard.type("/")
  await expect(numbered).toBeVisible()
  await page.waitForTimeout(150)
  expect(await highlightedRows(page)).toHaveLength(1)
  // Moving the pointer moves the one highlight to the row under it.
  await page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 2 + 1)
  await expect.poll(() => highlightedRows(page)).toEqual([expect.stringContaining("Numbered list")])
  // The arrows take it from there; still only one.
  await page.keyboard.press("ArrowDown")
  await expect.poll(() => highlightedRows(page)).toHaveLength(1)
  expect((await highlightedRows(page))[0]).not.toContain("Numbered list")
  await page.keyboard.press("Escape")
})

test("a slash menu that scrolls ends on a whole row", async ({ app, page }) => {
  await app.open([p("")])
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  await page.keyboard.type("/")
  const menu = page.getByRole("listbox")
  await expect(page.getByRole("option").first()).toBeVisible()
  const cut = async () => menu.evaluate((list) => {
    const popup = list.closest(".native-menu") as HTMLElement
    if (popup.scrollHeight <= popup.clientHeight) return "does not scroll"
    const edge = popup.getBoundingClientRect().bottom - parseFloat(getComputedStyle(popup).paddingBottom)
    const halves = [...popup.querySelectorAll('[role="option"]')].filter((row) => {
      const box = row.getBoundingClientRect()
      return box.top < edge - 0.5 && box.bottom > edge + 0.5
    })
    return halves.map((row) => row.textContent?.trim())
  })
  expect(await cut()).toEqual([])
  await page.keyboard.press("Escape")
})

test("rows filtered under a pointer that stays still keep the typed choice, so Enter picks it", async ({ app, page }) => {
  await app.open([p("")])
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  await page.keyboard.type("/")
  const second = page.getByRole("option").nth(1)
  await expect(second).toBeVisible()
  const box = (await second.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 3 })
  // Typing filters the rows; another row now lies under the pointer, which has not moved.
  await page.keyboard.type("head")
  await expect(page.getByRole("option").first()).toContainText("Heading 1")
  await page.waitForTimeout(200)
  await page.keyboard.press("Enter")
  await expect.poll(async () => (await app.saved()).content[0]?.type).toBe("h1")
})

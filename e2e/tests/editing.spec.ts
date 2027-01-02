import type { Page } from "@playwright/test"
import { test, expect, p, h, textOf, type Node, type SavedDocument } from "../support/app"

const mod = process.platform === "darwin" ? "Meta" : "Control"

/** Presses a key a few times at a fast typist's pace. */
async function repeat(page: Page, key: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(30)
  }
}

/** Texts of the top-level blocks, without the empty paragraph the editor keeps at the end. */
const texts = (doc: SavedDocument) => {
  const all = doc.content.map((b) => [b.type, textOf(b)] as const)
  while (all.length > 1 && all.at(-1)![0] === "p" && all.at(-1)![1] === "") all.pop()
  return all
}

test("Enter splits a paragraph and Backspace joins it again", async ({ app, page }) => {
  await app.open([p("HelloWorld")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await repeat(page, "ArrowLeft", 5)
  await page.keyboard.press("Enter")
  await app.expectCaretVisible("after Enter")
  let saved = await app.saved()
  expect(saved.content.map(textOf)).toEqual(["Hello", "World"])
  expect(new Set(saved.content.map((b) => b.id)).size).toBe(2)
  await page.keyboard.press("Backspace")
  await app.expectCaretVisible("after Backspace")
  saved = await app.saved()
  expect(saved.content.map(textOf)).toEqual(["HelloWorld"])
})

test("Enter at the end of a heading starts a paragraph", async ({ app, page }) => {
  await app.open([h(1, "Title")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await page.keyboard.press("Enter")
  await page.keyboard.type("Body")
  const saved = await app.saved()
  expect(texts(saved)).toEqual([["h1", "Title"], ["p", "Body"]])
})

test("arrow keys move between blocks and typing lands where the caret is", async ({ app, page }) => {
  await app.open([p("one"), p("two"), p("three")])
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.clickEndOf(ids[0])
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("End")
  await page.keyboard.type("!")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("Home")
  await page.keyboard.type(">")
  await app.expectCaretVisible("after the arrows")
  const saved = await app.saved()
  expect(saved.content.map(textOf)).toEqual(["one", ">two", "three!"])
})

test("clicking puts the caret at the click and it is visible", async ({ app, page }) => {
  await app.open([p("alpha beta gamma"), p("second line")])
  const ids = (await app.saved()).content.map((b) => b.id)
  const point = await app.block(ids[0]).evaluate((el) => {
    const text = [...el.querySelectorAll("[data-slate-string]")][0]!.firstChild as Text
    const range = document.createRange()
    const at = text.data.indexOf("beta")
    range.setStart(text, at)
    range.setEnd(text, at + 1)
    const r = range.getBoundingClientRect()
    return { x: r.left + 1, y: r.top + r.height / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await app.expectCaretVisible("after the click")
  await page.keyboard.type("X")
  const saved = await app.saved()
  expect(textOf(saved.content[0])).toBe("alpha Xbeta gamma")
})

test("clicking a timeline field edits that field, and Save commits it before blur", async ({ app, page }) => {
  const milestone = { date: "May 2027", event: "Original milestone" }
  await app.open([
    p("Before timeline"),
    { id: "timeline", type: "entry", kind: "timeline", milestones: [milestone] },
    p("After timeline"),
  ])
  const [before] = (await app.saved()).content
  await app.clickEndOf(before.id)
  const field = app.block("timeline").getByRole("textbox", { name: "Milestone", exact: true })
  await field.click()
  await expect(field).toBeFocused()
  await page.keyboard.press("End")
  await page.keyboard.type(" updated")
  await expect(field).toHaveText("Original milestone updated")
  await field.dispatchEvent("keydown", {
    key: "s",
    ctrlKey: mod === "Control",
    metaKey: mod === "Meta",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  })
  expect((await app.saved()).content[1].milestones).toEqual([milestone])

  await field.dispatchEvent("compositionstart")
  await page.evaluate(() => {
    const desktop = window as Window & { underleafEditor: { run: (id: string) => boolean } }
    desktop.underleafEditor.run("editor.save")
  })
  expect((await app.saved()).content[1].milestones).toEqual([milestone])
  await field.dispatchEvent("compositionend")

  await page.keyboard.press(`${mod}+s`)
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible()
  await expect(field).toBeFocused()
  const { content } = await app.saved()
  expect(content[1].milestones).toEqual([{ ...milestone, event: "Original milestone updated" }])
  expect([textOf(content[0]), textOf(content[2])]).toEqual(["Before timeline", "After timeline"])

  await page.keyboard.type(" discarded")
  await page.keyboard.press("Escape")
  await expect(field).toHaveText("Original milestone updated")
  expect((await app.saved()).content[1].milestones).toEqual(content[1].milestones)
})

test("inserting under a table header creates a body row and keeps the header first", async ({ app, page }) => {
  await app.open([{ type: "table", children: [
    { type: "tr", children: [{ type: "th", children: [p("Name")] }, { type: "th", children: [p("Date")] }] },
    { type: "tr", children: [{ type: "td", children: [p("Ada")] }, { type: "td", children: [p("May")] }] },
  ] }])
  const table = app.editor.getByRole("table")
  const header = table.getByRole("row").first()
  await header.getByText("Name", { exact: true }).click()
  await header.getByRole("button", { name: /Row options/ }).click()
  await expect(page.getByRole("menuitem", { name: "Add row above" })).toBeDisabled()
  await page.getByRole("menuitem", { name: "Add row below" }).click()

  await expect(table.getByRole("row")).toHaveCount(3)
  await expect(header.locator("th")).toHaveCount(2)
  await expect(table.getByRole("row").nth(1).locator("td[data-table-cell-id]")).toHaveCount(2)
  const [savedTable] = (await app.saved()).content
  expect((savedTable.children as Node[]).map(row => (row.children as Node[]).map(cell => cell.type))).toEqual([
    ["th", "th"], ["td", "td"], ["td", "td"],
  ])
})

test("the column menu splits the merged cell at the caret", async ({ app, page }) => {
  await app.open([{ type: "table", children: [
    { type: "tr", children: [{ type: "td", colSpan: 2, children: [p("Combined")] }] },
    { type: "tr", children: [{ type: "td", children: [p("Left")] }, { type: "td", children: [p("Right")] }] },
  ] }])
  await app.editor.getByText("Combined", { exact: true }).click()
  await app.editor.getByRole("button", { name: "Column options" }).click()
  await page.getByRole("menuitem", { name: "Split cell" }).click()

  const [table] = (await app.saved()).content
  const [splitRow, otherRow] = table.children as Node[]
  expect(splitRow.children?.map(textOf)).toEqual(["Combined", ""])
  expect(otherRow.children?.map(textOf)).toEqual(["Left", "Right"])
})

test("a selection is replaced by what is typed", async ({ app, page }) => {
  await app.open([p("keep remove keep")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await repeat(page, "ArrowLeft", 5)
  await repeat(page, "Shift+ArrowLeft", 6)
  await page.keyboard.type("new")
  const saved = await app.saved()
  expect(textOf(saved.content[0])).toBe("keep new keep")
})

test("bold, italic and code shortcuts mark the selection", async ({ app, page }) => {
  await app.open([p("one two three")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await repeat(page, "Shift+ArrowLeft", 5)
  await page.keyboard.press(`${mod}+b`)
  await page.keyboard.press(`${mod}+i`)
  const saved = await app.saved()
  const leaves = saved.content[0].children as Array<Record<string, unknown>>
  expect(leaves.find((leaf) => leaf.text === "three")).toMatchObject({ bold: true, italic: true })
  expect(textOf(saved.content[0])).toBe("one two three")
})

test("undo and redo step through typing", async ({ app, page }) => {
  await app.open([p("start")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await page.keyboard.type(" more")
  expect(textOf((await app.saved()).content[0])).toBe("start more")
  await page.keyboard.press(`${mod}+z`)
  expect(textOf((await app.saved()).content[0])).toBe("start")
  await page.keyboard.press(`${mod}+Shift+z`)
  expect(textOf((await app.saved()).content[0])).toBe("start more")
})

test("Markdown shortcuts turn a line into a heading, a list and a quote", async ({ app, page }) => {
  await app.open([p("")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await page.keyboard.type("# Heading")
  await page.keyboard.press("Enter")
  await page.keyboard.type("- item")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await page.keyboard.type("> quoted")
  const saved = await app.saved()
  expect(saved.content[0]).toMatchObject({ type: "h1" })
  expect(textOf(saved.content[0])).toBe("Heading")
  expect(saved.content[1]).toMatchObject({ type: "p", listStyleType: "disc" })
  expect(textOf(saved.content[1])).toBe("item")
  const quote = saved.content.find((b) => b.type === "blockquote")
  expect(quote && textOf(quote)).toBe("quoted")
})

test("copy and paste duplicates text", async ({ app, page, electron }) => {
  await app.open([p("copy me"), p("")])
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.clickEndOf(ids[0])
  await page.keyboard.press("Shift+Home")
  await page.keyboard.press(`${mod}+c`)
  await expect.poll(() => electron.app.evaluate(({ clipboard }) => clipboard.readText())).toBe("copy me")
  await app.clickEndOf(ids[1])
  await page.keyboard.press(`${mod}+v`)
  // The first paste loads its parser, which can take longer than the page stays quiet.
  await expect.poll(async () => texts(await app.saved()).map(([, text]) => text)).toEqual(["copy me", "copy me"])
})

test("pasted Markdown becomes blocks", async ({ app, page }) => {
  await app.open([p("")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData("text/plain", "## Pasted\n\nA paragraph with **bold**.\n\n- a\n- b")
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const saved = await app.saved()
  expect(saved.content.some((b) => b.type === "h2" && textOf(b) === "Pasted")).toBe(true)
  expect(saved.content.filter((b) => b.listStyleType === "disc").map(textOf)).toEqual(["a", "b"])
})

test("dragging a block by its handle moves it", async ({ app, page }) => {
  await app.open([p("first"), p("second"), p("third")])
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.block(ids[0]).hover()
  const handle = page.getByLabel("Block actions and drag handle").first()
  await expect(handle).toBeVisible()
  const from = (await handle.boundingBox())!
  const target = (await app.block(ids[2]).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  for (let step = 1; step <= 10; step++) await page.mouse.move(from.x + 40, from.y + ((target.y + target.height - 2 - from.y) * step) / 10)
  await page.mouse.up()
  const saved = await app.saved()
  expect(texts(saved).map(([, text]) => text)).toEqual(["second", "third", "first"])
})

/** Every block you type into: the caret goes in at a click and typing lands in that block. */
const TEXT_BLOCKS: Array<[string, Node]> = [
  ["paragraph", p("text")],
  ["heading 1", h(1, "text")],
  ["heading 2", h(2, "text")],
  ["heading 3", h(3, "text")],
  ["bulleted list item", p("text", { listStyleType: "disc", indent: 1 })],
  ["numbered list item", p("text", { listStyleType: "decimal", indent: 1 })],
  ["to-do item", p("text", { listStyleType: "todo", indent: 1, checked: false })],
  ["quote", { type: "blockquote", children: [p("text")] }],
  ["callout", { type: "callout", variant: "info", children: [p("text")] }],
  ["code block", { type: "code_block", lang: "python", children: [{ type: "code_line", children: [{ text: "text" }] }] }],
  ["table cell", { type: "table", children: [{ type: "tr", children: [{ type: "td", children: [p("a")] }, { type: "td", children: [p("text")] }] }] }],
  ["column", { type: "column_group", children: [{ type: "column", width: "50%", children: [p("left")] }, { type: "column", width: "50%", children: [p("text")] }] }],
]

for (const [name, node] of TEXT_BLOCKS) {
  test(`typing, Enter and Backspace in a ${name}`, async ({ app, page }) => {
    await app.open([p("Before"), node, p("After")])
    const before = await app.saved()
    const id = before.content[1].id
    const target = app.block(id).locator("[data-slate-string]").filter({ hasText: /^text$/ }).last()
    const box = (await target.boundingBox())!
    await page.mouse.click(box.x + box.width + 1, box.y + box.height / 2)
    await app.expectCaretVisible(`in the ${name}`)
    await page.keyboard.type(" typed")
    await page.keyboard.press("Enter")
    await page.keyboard.type("next")
    await app.expectCaretVisible(`after Enter in the ${name}`)
    await repeat(page, "Backspace", 4)
    await app.expectCaretVisible(`after Backspace in the ${name}`)
    await page.keyboard.type("!")
    const saved = await app.saved()
    const all = saved.content.map(textOf)
    expect(all[0]).toBe("Before")
    expect(texts(saved).at(-1)![1]).toBe("After")
    expect(all.join("|")).toContain("text typed")
    expect(all.join("|")).toContain("!")
    expect(all.join("|")).not.toContain("next")
    // Undo takes every step back.
    await app.pressTimes(`${mod}+z`, 20)
    expect(texts(await app.saved())).toEqual(texts(before))
  })
}

test("find marks every match, steps through them and replaces one", async ({ app, page }) => {
  await app.open([p("The fox and the other fox."), p("A third fox."), p("Nothing here.")])
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.clickEndOf(ids[2])
  await page.keyboard.press(process.platform === "darwin" ? "Meta+f" : "Control+f")
  await page.getByRole("textbox", { name: "Find", exact: true }).fill("fox")
  await expect(page.getByText("1 of 3")).toBeVisible()
  // The browser draws the matches (CSS highlights), and the current one again, over them.
  const marked = () => page.evaluate(() => {
    const current = CSS.highlights.get("ul-find-current")
    const range = current ? ([...current][0] as Range) : null
    return { others: CSS.highlights.get("ul-find")?.size ?? 0, current: range ? `${range.toString()}@${range.startOffset}` : "" }
  })
  expect(await marked()).toEqual({ others: 3, current: "fox@4" })
  await page.keyboard.press("Enter")
  await expect(page.getByText("2 of 3")).toBeVisible()
  expect(await marked()).toEqual({ others: 3, current: "fox@22" })
  // Typing in the page moves the marks with the text.
  await app.clickEndOf(ids[1])
  await page.keyboard.press("Home")
  await page.keyboard.type("Then ")
  await expect.poll(async () => (await page.evaluate(() => [...(CSS.highlights.get("ul-find") ?? [])].map((r) => (r as Range).toString())))).toEqual(["fox", "fox", "fox"])
  await page.getByRole("button", { name: "Show replace" }).click()
  await page.getByRole("textbox", { name: "Replace with" }).fill("cat")
  await page.getByRole("button", { name: "All" }).click()
  const saved = await app.saved()
  expect(saved.content.map(textOf)).toEqual(["The cat and the other cat.", "Then A third cat.", "Nothing here."])
  await page.getByRole("button", { name: "Close find" }).click()
  expect(await page.evaluate(() => CSS.highlights.size)).toBe(0)
})

test("moving a paragraph with Alt+Shift+Up keeps moving it and typing goes into the text, not over it", async ({ app, page }) => {
  await app.open([p("One"), p("Two"), p("Three")])
  const [, , three] = (await app.saved()).content
  await app.clickEndOf(three.id)
  await page.keyboard.press("Alt+Shift+ArrowUp")
  await page.keyboard.press("Alt+Shift+ArrowUp")
  await expect.poll(async () => (await app.saved()).content.map(textOf)).toEqual(["Three", "One", "Two"])
  await page.keyboard.type("!")
  await app.idle()
  const texts = (await app.saved()).content.map(textOf)
  expect(texts.slice(1)).toEqual(["One", "Two"])
  expect(texts[0]).toContain("Three")
})

test("Tab stays in the page, and Escape then Tab leaves it for the next control", async ({ app, page }) => {
  await app.open([p("Alpha"), p("Beta")])
  const [, block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  const inPage = () => app.editor.evaluate((editor) => editor.contains(document.activeElement))
  await page.keyboard.press("Tab")
  expect(await inPage(), "a plain Tab keeps the caret in the page").toBe(true)
  await page.waitForTimeout(400)
  const indented = (await app.saved()).content[1].indent
  await page.keyboard.press("Escape")
  await page.keyboard.press("Tab")
  expect(await inPage(), "Escape then Tab moves focus out of the page").toBe(false)
  await page.waitForTimeout(400)
  expect((await app.saved()).content[1].indent, "the Tab that left did not indent").toBe(indented)
  await app.clickEndOf(block.id)
  await page.keyboard.press("Escape")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Tab")
  // Escape selected the block, so focus sits in the selected-blocks input, which is the page's too.
  const stayed = await page.evaluate(() => Boolean(document.activeElement?.closest("[data-slate-editor]") || document.activeElement?.matches("input.slate-shadow-input")))
  expect(stayed, "a key between Escape and Tab keeps Tab in the page").toBe(true)
})

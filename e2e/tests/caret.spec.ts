import { test, expect, p, h, textOf, type App, type Node, type SavedDocument } from "../support/app"

const mod = process.platform === "darwin" ? "Meta" : "Control"

/** Texts of the top-level blocks, without the empty paragraph the editor keeps at the end. */
const texts = (doc: SavedDocument) => {
  const all = doc.content.map(textOf)
  while (all.length > 1 && all.at(-1) === "") all.pop()
  return all
}

async function openAt(app: App, content: Node[], index: number): Promise<string[]> {
  await app.open(content)
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.clickEndOf(ids[index])
  return ids
}

const FIGURES: Node[] = [
  { type: "barchart", chartType: "bar", labels: ["a", "b"], datasets: [{ label: "Series 1", data: [1, 2] }] },
  { type: "plot", functions: [{ expression: "x" }] },
  { type: "mermaid", source: "graph TD; A-->B" },
  { type: "bibliography", entries: [] },
]

for (const figure of FIGURES) {
  test(`typing after a click on a ${figure.type} changes no other block`, async ({ app, page }) => {
    const ids = await openAt(app, [p("Alpha para"), p("Before"), figure, p("After")], 3)
    const box = (await app.block(ids[2]).boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.type("Q")
    await page.keyboard.press("Delete")
    expect(texts(await app.saved())).toEqual(["Alpha para", "Before", "After"])
  })
}

test("clicking a callout title puts the caret in its body", async ({ app, page }) => {
  await openAt(app, [p("above"), { type: "callout", title: "A title", children: [p("inside")] }, p("below")], 2)
  await page.getByText("A title", { exact: true }).click()
  await page.keyboard.type("Q")
  expect(texts(await app.saved())).toEqual(["above", "Qinside", "below"])
})

test("typing goes on after a reference that was just inserted", async ({ app, page }) => {
  await openAt(app, [h(1, "Intro"), p("See here ")], 1)
  await app.slash("Reference")
  await expect(page.getByRole("combobox", { name: "Search references" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("dialog", { name: "Insert reference" })).toHaveCount(0)
  await page.keyboard.type("R")
  const saved = await app.saved()
  expect(textOf(saved.content[0])).toBe("Intro")
  expect(textOf(saved.content[1])).toBe("See here R")
})

test("a selected block that is cut goes back where it was when pasted", async ({ app, page }) => {
  await openAt(app, [p("aaa"), p("bbb"), p("ccc"), p("ddd"), p("eee")], 3)
  await page.keyboard.press("Escape")
  await page.keyboard.press(`${mod}+x`)
  await page.keyboard.press(`${mod}+v`)
  await app.expectCaretVisible("after cut and paste")
  expect(texts(await app.saved())).toEqual(["aaa", "bbb", "ccc", "ddd", "eee"])
})

for (const key of ["Delete", "Backspace"]) {
  test(`${key} on a selected block leaves the caret where the block was`, async ({ app, page }) => {
    await openAt(app, [p("aaa"), p("bbb"), p("ccc")], 1)
    await page.keyboard.press("Escape")
    await page.keyboard.press(key)
    await page.keyboard.type("!")
    expect(texts(await app.saved())).toEqual(["aaa!", "ccc"])
  })
}

test("the first footnote of a window keeps what is typed into it", async ({ app, page }) => {
  await openAt(app, [p("See here "), p("Second")], 0)
  await app.slash("Footnote")
  await page.waitForTimeout(800)
  await page.keyboard.type("Note words")
  const saved = await app.saved()
  expect(textOf(saved.content[1])).toBe("Second")
  const note = saved.content.find((b) => b.type === "footnoteDefinition")
  expect(textOf(note)).toBe("Note words")
})

test("Escape in a link closes its box and keeps the paragraph", async ({ app, page }) => {
  await app.open([{ type: "p", children: [{ text: "Go " }, { type: "a", url: "https://example.com", children: [{ text: "here" }] }, { text: " now" }] }])
  await app.editor.getByText("here").click()
  const edit = page.getByRole("button", { name: /edit link/i })
  await edit.waitFor()
  await page.keyboard.press("Escape")
  await expect(edit).toBeHidden()
  await page.keyboard.type("k")
  const text = textOf((await app.saved()).content[0])
  expect(text).toContain("Go ")
  expect(text).toContain("k")
  expect(text).toContain(" now")
})

test("Escape closes Find after Replace all", async ({ app, page }) => {
  await openAt(app, [p("one one")], 0)
  await page.keyboard.press(`${mod}+f`)
  await page.getByRole("textbox", { name: "Find", exact: true }).fill("one")
  await page.getByRole("button", { name: "Show replace" }).click()
  await page.getByRole("textbox", { name: "Replace with" }).fill("two")
  await page.getByRole("button", { name: "All", exact: true }).click()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("search", { name: "Find in document" })).toHaveCount(0)
})

test("Side by side starts in the first column", async ({ app, page }) => {
  await openAt(app, [p("")], 0)
  await app.slash("Side by side")
  await page.keyboard.type("left")
  const group = (await app.saved()).content.find((b) => b.type === "column_group")!
  expect((group.children as Node[]).map(textOf)).toEqual(["left", ""])
})

test("Backspace on a selected callout leaves the caret where the block was", async ({ app, page }) => {
  await openAt(app, [p("above"), { type: "callout", variant: "info", children: [p("inside")] }, p("below")], 1)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Backspace")
  await page.keyboard.type("!")
  expect(texts(await app.saved())).toEqual(["above!", "below"])
})

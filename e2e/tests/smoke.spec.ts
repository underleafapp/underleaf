import { test, expect, p } from "../support/app"

test("types into a paragraph and saves it", async ({ app, page }) => {
  await app.open([p("Hello")])
  const id = (await app.saved()).content[0].id
  await app.clickEndOf(id)
  await app.expectCaretVisible("after clicking the paragraph")
  await page.keyboard.type(" world")
  const saved = await app.saved()
  expect(saved.content[0].children).toEqual([{ text: "Hello world" }])
})

test("/code makes an empty code block with the caret in it", async ({ app, page }) => {
  await app.open([p("Intro"), p("")])
  const [, empty] = (await app.saved()).content
  await app.clickEndOf(empty.id)
  await app.slash("code")
  await app.expectCaretVisible("in the new code block")
  await page.keyboard.type("x = 1")
  const saved = await app.saved()
  const code = saved.content.find((b) => b.type === "code_block")
  expect(code, "a code block").toBeTruthy()
  expect(JSON.stringify(code)).toContain("x = 1")
})

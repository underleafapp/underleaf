import { test, expect, p, textOf } from "../support/app"

test("Insert searches page elements and inserts blocks from the keyboard", async ({ app, page }) => {
  await app.open([p("Start here")])
  await app.editor.getByText("Start here").click()
  const insert = page.getByRole("button", { name: "Insert", exact: true })
  await insert.click()
  const search = page.getByRole("textbox", { name: "Search blocks" })
  await expect(search).toBeFocused()
  await expect(page.getByRole("button", { name: "Title block" })).toBeVisible()
  await search.fill("page break")
  await expect(page.locator("[data-insert-picker] button")).toHaveCount(1)
  await search.fill("terminal")
  await search.press("Enter")
  await expect(search).toBeHidden()
  await expect(
    app.editor.locator('[data-slate-node="element"]').filter({ hasText: "Start here" }).first(),
  ).toBeVisible()
  await expect.poll(async () => (await app.saved()).content.some((node) => node.type === "terminal")).toBe(true)
})

test("selection opens Agent with the draft and keeps comments under More", async ({ app, page }) => {
  await app.open([p("Passage")])
  await app.editor.getByText("Passage").dblclick()
  const comment = page.getByRole("button", { name: "Comment", exact: true })
  await expect(comment).toBeHidden()
  await page.getByRole("button", { name: "More options", exact: true }).click()
  await expect(comment).toBeVisible()
  await page.getByRole("button", { name: "Ask AI", exact: true }).click()
  await page.getByPlaceholder("Describe an edit…").fill("Explain the premise")
  await page.getByRole("button", { name: "Continue in Agent chat" }).click()
  const panel = page.getByRole("complementary", { name: "Document panel" })
  await expect(panel.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true")
  await expect(panel.getByRole("tab", { name: "Insert" })).toHaveCount(0)
  await expect(panel.locator("textarea").last()).toHaveValue("Explain the premise")
  await expect(panel.getByText("Selection · Passage", { exact: true })).toBeVisible()
})

test("dragging a block from Insert places it on the page", async ({ app, page }) => {
  await app.open([p("One"), p("Two")])
  await page.getByRole("button", { name: "Insert", exact: true }).click()
  const tile = page.locator("[data-insert-picker]").getByRole("button", { name: "Divider" })
  await tile.scrollIntoViewIfNeeded()
  await tile.hover()
  const target = (await app.editor.getByText("Two").boundingBox())!
  await page.mouse.down()
  await page.mouse.move(target.x + 8, target.y + 2, { steps: 45 })
  await page.mouse.up()
  // A divider leaves an empty paragraph for the next line of typing.
  await expect
    .poll(async () => (await app.saved()).content.map((node) => (node.type === "hr" ? "hr" : textOf(node))))
    .toEqual(["One", "hr", "", "Two"])
})

test("the comment shortcut opens a private thread on the selected passage", async ({ app, page }) => {
  await app.open([p("Passage")])
  await app.editor.getByText("Passage").dblclick()
  await expect(page.getByRole("button", { name: "Ask AI", exact: true })).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Alt+m")
  const dialog = page.getByRole("dialog").filter({ hasText: "Comments and changes" })
  await dialog.getByRole("textbox", { name: "Comment" }).fill("Check the source")
  await dialog.getByRole("button", { name: "Comment", exact: true }).click()
  await expect(dialog.getByText("Check the source")).toBeVisible()
  await dialog.getByRole("button", { name: "Resolve", exact: true }).click()
  await expect(dialog.getByText("Check the source")).toBeHidden()
})

test("MCP settings switch between the setup prompt and individual local fields", async ({ page }) => {
  await page.goto("underleaf://localhost/settings?section=agents")
  await page.getByRole("radio", { name: "Underleaf in other apps" }).click()
  const setup = page.getByRole("region", { name: "Use Underleaf in other apps" })
  await expect(setup.getByRole("button", { name: "Copy prompt" })).toBeVisible()
  await setup.getByText("View setup prompt").click()
  await expect(setup.getByTestId("agent-setup-prompt")).toContainText("underleaf-mcp")
  await setup.getByRole("radio", { name: "ChatGPT Work" }).click()
  await expect(setup.getByText("--root", { exact: true })).toBeVisible()
  await expect(setup.getByRole("button", { name: "Copy Argument 2" })).toBeVisible()
  await setup.getByRole("radio", { name: /Codex/ }).click()
  await expect(setup.getByTestId("agent-setup-prompt")).toBeHidden()
})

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

test("Insert does not offer retired blocks", async ({ app, page }) => {
  await app.open([p("Start here")])
  await page.getByRole("button", { name: "Insert", exact: true }).click()
  const search = page.getByRole("textbox", { name: "Search blocks" })
  for (const retired of ["theorem", "problem", "key figures", "memo header", "resume", "invoice"]) {
    await search.fill(retired)
    await expect(page.getByText("No matching blocks or pages", { exact: true }), retired).toBeVisible()
  }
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

test("MCP settings show the setup prompt and individual local fields together", async ({ page }) => {
  await page.goto("underleaf://localhost/settings?section=agents")
  const toggle = page.getByRole("button", { name: /Underleaf in other apps/ })
  await toggle.click()
  const setup = page.getByRole("region", { name: "Use Underleaf in other apps" })
  await expect(setup.getByRole("button", { name: "Copy prompt" })).toBeVisible()
  await setup.getByText("View setup prompt").click()
  await expect(setup.getByTestId("agent-setup-prompt")).toContainText("underleaf-mcp")
  await expect(setup.getByText("--root", { exact: true })).toBeVisible()
  await expect(setup.getByRole("button", { name: "Copy Argument 2" })).toBeVisible()
  await expect(setup.getByTestId("agent-setup-prompt")).toBeVisible()
  await toggle.click()
  await expect(setup).toBeHidden()
})

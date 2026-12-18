import { test, expect, p, h, textOf, type App, type SavedDocument } from "../support/app"

const mod = process.platform === "darwin" ? "Meta" : "Control"

/** A small seeded generator, so a failing run can be replayed with E2E_SEED. */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The saved file must stay a valid document: unique ids, elements with children, text leaves with text. */
function expectValid(doc: SavedDocument): void {
  expect(Array.isArray(doc.content) && doc.content.length > 0, "the document has blocks").toBe(true)
  const ids = new Set<string>()
  const walk = (node: unknown, top: boolean) => {
    expect(node && typeof node === "object", "every node is an object").toBe(true)
    const record = node as Record<string, unknown>
    if ("text" in record) {
      expect(typeof record.text, "a text leaf holds a string").toBe("string")
      return
    }
    expect(typeof record.type, "an element has a type").toBe("string")
    if (top) expect(typeof record.id, `a top-level ${String(record.type)} has an id`).toBe("string")
    if (typeof record.id === "string") {
      expect(ids.has(record.id), `id ${record.id} is used once`).toBe(false)
      ids.add(record.id)
    }
    const children = record.children
    expect(Array.isArray(children) && children.length > 0, `a ${String(record.type)} has children`).toBe(true)
    for (const child of children as unknown[]) walk(child, false)
  }
  for (const block of doc.content) walk(block, true)
}

/** After abuse the editor must still take a click and typing, and save it. */
async function expectStillEditable(app: App): Promise<void> {
  // Keys must never reach the header's buttons (Tab used to walk there and Enter opened
  // Version history); if a dialog is open anyway, Escape must close it.
  const openDialog = app.page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible')
  await app.page.keyboard.press("Escape")
  await app.page.keyboard.press("Escape")
  for (let attempt = 0; attempt < 4 && (await openDialog.count()) > 0; attempt++) {
    await app.page.waitForTimeout(150)
    await app.page.keyboard.press("Escape")
  }
  const dialogInfo = await app.page.evaluate(() => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].map((d) => `${(d as HTMLElement).innerText.slice(0, 60).replace(/\s+/g, " ")} [state=${d.getAttribute("data-state")}, focus inside=${d.contains(document.activeElement)}, active=${document.activeElement?.tagName}]`).join(" | "))
  await expect(openDialog, `Escape closes every dialog (${dialogInfo})`).toHaveCount(0)
  const clickLastText = async () => {
    const point = await app.editor.evaluate((editor) => {
      const strings = [...editor.querySelectorAll("[data-slate-string], [data-slate-zero-width]")].filter((el) => el.getBoundingClientRect().height > 0 && !el.closest("[contenteditable=false]"))
      const last = strings.at(-1) as HTMLElement | undefined
      if (!last) return null
      last.scrollIntoView({ block: "center" })
      const r = last.getBoundingClientRect()
      // Click at the right of the line, inside its block: an empty line's text has no width,
      // and a point just left of it is the block's drag handle.
      const block = last.closest('[data-slate-node="element"]')?.getBoundingClientRect() ?? r
      return { x: block.right - 4 > r.right ? block.right - 4 : r.right - 1, y: r.top + r.height / 2 }
    })
    expect(point, "the page still has a line to click").not.toBeNull()
    await app.page.mouse.click(point!.x, point!.y)
    await app.page.waitForTimeout(150)
  }
  const editorHasFocus = () => app.editor.evaluate((editor) => editor.contains(document.activeElement))
  await clickLastText()
  // A click that only closes something left open (a menu, the find bar) is fine; the next one must land.
  for (let attempt = 0; attempt < 2 && !(await editorHasFocus()); attempt++) await clickLastText()
  const focused = await app.page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName} ${a.getAttribute("role") ?? ""} ${(a as HTMLElement).innerText?.slice(0, 160).replace(/\s+/g, " ")}` : "none" })
  expect(await editorHasFocus(), `a click puts the caret back in the page (focus is on ${focused})`).toBe(true)
  await app.page.keyboard.press(`${mod}+End`)
  await app.page.keyboard.type("Zq7")
  const saved = await app.saved()
  expectValid(saved)
  expect(saved.content.map(textOf).join("\n")).toContain("Zq7")
}

const KEYS = ["Enter", "Backspace", "Delete", "Tab", "Shift+Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Shift+ArrowLeft", "Shift+ArrowRight", "Shift+ArrowDown", `${mod}+z`, `${mod}+Shift+z`, `${mod}+b`, `${mod}+i`, `${mod}+a`, `${mod}+c`, `${mod}+x`, `${mod}+v`, `${mod}+Enter`, "Escape"]

// Seed 7 cut an empty last block with every block selected (Slate threw on the missing range end).
for (const seed of [Number(process.env.E2E_SEED ?? 1), 2, 3, 7]) {
  test(`random keys never break the document (seed ${seed})`, async ({ app, page }) => {
    test.setTimeout(180_000)
    const next = random(seed)
    await app.open([h(1, "Fuzz"), p("Some text to chew on."), { type: "code_block", lang: "js", children: [{ type: "code_line", children: [{ text: "let x = 1" }] }] }, p("item", { listStyleType: "disc", indent: 1 }), { type: "table", children: [{ type: "tr", children: [{ type: "td", children: [p("a")] }, { type: "td", children: [p("b")] }] }] }, p("End")])
    const ids = (await app.saved()).content.map((b) => b.id)
    await app.clickEndOf(ids[1])
    const actions: string[] = []
    for (let step = 0; step < 400; step++) {
      const roll = next()
      if (roll < 0.45) {
        const text = "abc def ghi ".slice(Math.floor(next() * 8)).slice(0, 1 + Math.floor(next() * 4))
        actions.push(JSON.stringify(text))
        await page.keyboard.type(text)
      } else {
        let key = KEYS[Math.floor(next() * KEYS.length)]
        // Escape then Tab leaves the page on purpose (the keyboard's way out of the text); this test is about keys
        // that stay in it.
        if (key.endsWith("Tab") && actions.at(-1) === "Escape") key = "ArrowRight"
        actions.push(key)
        await page.keyboard.press(key)
      }
    }
    test.info().annotations.push({ type: "last keys", description: actions.slice(-25).join(" ") })
    await expectStillEditable(app)
  })
}

test("rapid undo and redo far past the history never break the document", async ({ app, page }) => {
  await app.open([p("Base")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  for (let i = 0; i < 30; i++) {
    await page.keyboard.type(` w${i}`)
    if (i % 5 === 0) await page.keyboard.press("Enter")
  }
  for (let i = 0; i < 200; i++) await page.keyboard.press(`${mod}+z`)
  expect((await app.saved()).content.map(textOf)).toEqual(["Base"])
  for (let i = 0; i < 200; i++) await page.keyboard.press(`${mod}+Shift+z`)
  const redone = await app.saved()
  expectValid(redone)
  expect(redone.content.map(textOf).join(" ")).toContain("w29")
  await expectStillEditable(app)
})

test("a huge paste lands whole and the editor keeps up", async ({ app, page }) => {
  test.setTimeout(180_000)
  await app.open([p("Top"), p("")])
  const ids = (await app.saved()).content.map((b) => b.id)
  await app.clickEndOf(ids[1])
  const lines = Array.from({ length: 1500 }, (_, i) => `Line ${i} with some words to wrap around the page width a little.`)
  const started = Date.now()
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData("text/plain", text)
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  }, lines.join("\n\n"))
  await expect.poll(async () => (await app.saved()).content.length, { timeout: 30_000 }).toBeGreaterThan(1000)
  const saved = await app.saved()
  const elapsed = Date.now() - started
  expectValid(saved)
  const text = saved.content.map(textOf)
  expect(text).toContain("Line 0 with some words to wrap around the page width a little.")
  expect(text).toContain("Line 1499 with some words to wrap around the page width a little.")
  expect(elapsed, "pasting 1,500 paragraphs takes under 20 s").toBeLessThan(20_000)
  // Typing at the end of a long document still responds quickly.
  await page.keyboard.type("Fast")
  const typed = Date.now()
  await expect.poll(async () => (await app.saved()).content.map(textOf).join("\n")).toContain("Fast")
  expect(Date.now() - typed).toBeLessThan(10_000)
})

test("pasting hostile HTML keeps only text", async ({ app, page }) => {
  await app.open([p("")])
  const [block] = (await app.saved()).content
  await app.clickEndOf(block.id)
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData("text/html", `<p>safe<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script><iframe src="https://example.com"></iframe></p>`)
    data.setData("text/plain", "safe")
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const saved = await app.saved()
  expectValid(saved)
  expect(saved.content.map(textOf).join("")).toContain("safe")
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  expect(JSON.stringify(saved.content)).not.toContain("<script")
})

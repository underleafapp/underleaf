import { test, expect } from "../support/app"
import { heartDocument, layoutProblems, resetView, zoomTo } from "../support/layout"

test.afterEach(async ({ page }) => resetView(page))

for (const [type, label, before, after] of [
  ["terminal", "Terminal text", "$ pwd", "$ pwd\n/home"],
  ["mermaid", "Mermaid source", "graph TD\nA --> B", "graph TD\nA --> C"],
] as const) {
  test(`a buffered ${type} edit reaches the saved document`, async ({ app, page }) => {
    await app.open([{ type, id: "source-block", source: before }])
    await page.locator("figure button[title^='Edit']").first().click()
    const source = page.getByRole("textbox", { name: label })
    await source.fill(after)
    await source.blur()
    expect((await app.saved()).content.find(node => node.id === "source-block")?.source).toBe(after)
  })
}

/** Drags a figure's edge handle sideways by `dx` and returns the drawing's size before and after. */
async function dragHandle(page: import("@playwright/test").Page, figure: import("@playwright/test").Locator, side: "left" | "right", dx: number) {
  // The drawing itself, not an icon: the largest picture in the figure.
  const drawing = figure.locator(".ul-diagram-drawing > svg").first()
  await figure.scrollIntoViewIfNeeded()
  const before = (await drawing.boundingBox())!
  const box = (await figure.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const handle = figure.getByRole("slider", { name: `Resize media ${side}` })
  await expect(handle).toBeAttached()
  const grip = (await handle.boundingBox())!
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 10; step++) await page.mouse.move(x + (dx * step) / 10, y)
  await page.mouse.up()
  await page.waitForTimeout(300)
  return { before, after: (await drawing.boundingBox())! }
}

for (const [id, zoom] of [["fig-conduction", 100], ["fig-flow", 100], ["fig-flow", 150]] as const) {
  test(`a diagram resizes from its edge handles, larger and back smaller (${id} at ${zoom}%)`, async ({ app, page }) => {
    // Both diagrams fill the column at their natural size, so they start narrower to have room to grow.
    const heart = heartDocument()
    await app.openPages({ ...heart, content: heart.content.map((node) => node.id === id ? { ...node, width: "65%" } : node) })
    // A previous editor can leave the sidebar open and hide the zoom controls.
    await resetView(page)
    await zoomTo(page, zoom)
    const figure = page.locator(`[data-block-id="${id}"]`).first()
    const larger = await dragHandle(page, figure, "right", 100)
    expect(larger.after.width, "wider after dragging the right edge out").toBeGreaterThan(larger.before.width + 40)
    expect(larger.after.height, "and taller, keeping its shape").toBeGreaterThan(larger.before.height + 10)
    // The edge follows the pointer: dragged 100 screen pixels out on one side of a centered figure, it grows by about twice that.
    expect(Math.abs(larger.after.width - larger.before.width - 200)).toBeLessThan(30)
    const saved = (await app.saved()).content.find((node) => node.id === id) as { width?: unknown }
    expect(saved.width, "the new width is saved").toBeTruthy()
    const smaller = await dragHandle(page, figure, "right", -50)
    expect(smaller.after.width, "narrower after dragging it back in").toBeLessThan(smaller.before.width - 40)
  })
}

/** The flowchart an agent drew for the heart guide: two circuits, one box under another, far taller than a page. */
const TALL_FLOW = `flowchart TD
  A[Body Tissues] --> B[Superior and Inferior Venae Cavae]
  subgraph R[Right Heart and Pulmonary Circuit]
    B --> C[Right Atrium]
    C -->|Tricuspid Valve| D[Right Ventricle]
    D -->|Pulmonary Valve| E[Pulmonary Arteries]
    E --> F[Lungs - Gas Exchange]
  end
  F --> G[Pulmonary Veins]
  subgraph L[Left Heart and Systemic Circuit]
    G --> H[Left Atrium]
    H -->|Mitral Valve| I[Left Ventricle]
    I -->|Aortic Valve| J[Aorta]
    J --> K[Arteries]
    K --> M[Arterioles]
    M --> N[Capillaries]
    N --> O[Venules]
    O --> P[Veins]
  end
  P --> A`

for (const [label, extra] of [["at its natural size", {}], ["resized to the full width", { width: "100%" }], ["resized to half the width", { width: "50%" }]] as const) {
  for (const filler of [0, 12]) {
    test(`a diagram taller than a page scales to fit one page (${label}, ${filler} lines before it)`, async ({ app, page }) => {
      const lines = Array.from({ length: filler }, (_, index) => ({ type: "p", children: [{ text: `A line before the diagram (${index + 1}).` }] }))
      await app.openPages([
        { type: "h1", children: [{ text: "Blood flow" }] },
        ...lines,
        { type: "mermaid", id: "tall-flow", source: TALL_FLOW, caption: "Sequential pathway of blood through the heart", ...extra, children: [{ text: "" }] },
        { type: "p", children: [{ text: "After the diagram." }] },
      ])
      const drawing = page.locator('[data-block-id="tall-flow"] .ul-diagram-drawing > svg').first()
      await expect(drawing).toBeVisible()
      await app.idle()
      const sheet = (await page.locator("[data-page-sheet]").first().boundingBox())!
      const box = (await drawing.boundingBox())!
      expect(box.height, "the drawing is shorter than a page").toBeLessThan(sheet.height * 0.9)
      expect(box.height, "and still drawn large").toBeGreaterThan(sheet.height * 0.3)
      expect(await layoutProblems(page)).toEqual([])
    })
  }
}

for (const extra of [{}, { width: "100%" }] as const) {
  test(`a terminal block longer than a page scales to fit one page (${"width" in extra ? "full width" : "natural size"})`, async ({ app, page }) => {
    const output = Array.from({ length: 140 }, (_, index) => `line ${index + 1}: compiling module_${index}.rs ... ok`).join("\n")
    await app.openPages([
      { type: "h1", children: [{ text: "Build log" }] },
      { type: "terminal", id: "long-log", source: `$ cargo build\n${output}`, title: "zsh", ...extra, children: [{ text: "" }] },
      { type: "p", children: [{ text: "After the log." }] },
    ])
    const drawing = page.locator('[data-block-id="long-log"] svg').first()
    await expect(drawing).toBeVisible()
    await app.idle()
    const sheet = (await page.locator("[data-page-sheet]").first().boundingBox())!
    expect((await drawing.boundingBox())!.height).toBeLessThan(sheet.height * 0.9)
    expect(await layoutProblems(page)).toEqual([])
  })
}

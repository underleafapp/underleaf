import { expect, it, vi } from "vitest"
import { whenPrintReady } from "./print-ready"
import { measurePages } from "./print-pages"

it("measures overlapping page ranges before changing the sheet", () => {
  const parent = document.createElement("div")
  parent.innerHTML = '<div><div data-slate-editor><p></p><p></p><p></p></div></div>'
  const sheet = parent.firstElementChild as HTMLElement
  const bounds = [[50, 80], [990, 1030], [3050, 3090]]
  sheet.querySelectorAll("p").forEach((block, index) => {
    const [top, bottom] = bounds[index]!
    block.getBoundingClientRect = () => new DOMRect(0, top, 50, bottom! - top!)
  })
  const layout = measurePages(sheet, 4, 800, 1000)
  expect(layout?.ranges).toEqual([{ first: 0, end: 2 }, { first: 1, end: 2 }, { first: 2, end: 2 }, { first: 2, end: 3 }])
  expect(layout?.positions.map(p => p.page)).toEqual([1, 1, 4])
  expect(parent.firstElementChild).toBe(sheet)
})

it.each([false, true])("waits for actual layout changes after remeasurement (changed: %s)", async changed => {
  vi.useFakeTimers()
  const fonts = Object.getOwnPropertyDescriptor(document, "fonts")
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
  const sheet = document.createElement("div")
  let passes = 0
  const measure = () => {
    passes++
    if (changed && passes === 1) sheet.append("A late figure")
  }
  window.addEventListener("underleaf:relayout", measure)
  try {
    let ready = false
    const result = whenPrintReady(() => sheet, () => ({
      widthPx: 800, heightPx: 1000, marginPx: 60, pageCount: 1, hasCover: false, chapterBreaks: false,
    })).then(() => { ready = true })
    await vi.advanceTimersByTimeAsync(600)
    expect(passes).toBe(1)
    expect(ready).toBe(!changed)
    await vi.advanceTimersByTimeAsync(500)
    await result
    expect(passes).toBe(changed ? 2 : 1)
  } finally {
    window.removeEventListener("underleaf:relayout", measure)
    if (fonts) Object.defineProperty(document, "fonts", fonts)
    else Reflect.deleteProperty(document, "fonts")
    vi.useRealTimers()
  }
})

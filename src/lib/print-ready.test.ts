import { expect, it, vi } from "vitest"
import { whenPrintReady } from "./print-ready"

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

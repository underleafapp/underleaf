import { afterEach, describe, expect, it, vi } from "vitest"
import { withLayoutTransition } from "./layout-transition"

type StartViewTransition = (update: () => void) => {
  finished: Promise<void>
  skipTransition: () => void
}

function installViewTransitions(reducedMotion = false) {
  let resolveFinished: () => void = () => {}
  const start = vi.fn<StartViewTransition>((update) => {
    update()
    return {
      finished: new Promise<void>((resolve) => { resolveFinished = resolve }),
      skipTransition: vi.fn(),
    }
  })
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true })
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches: reducedMotion && query.includes("reduce"),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
  return { start, finish: () => resolveFinished() }
}

afterEach(() => {
  Reflect.deleteProperty(document, "startViewTransition")
  document.documentElement.className = ""
  vi.restoreAllMocks()
})

describe("withLayoutTransition", () => {
  it("applies the update directly when the browser has no view transitions", () => {
    const update = vi.fn()
    withLayoutTransition(update)
    expect(update).toHaveBeenCalledOnce()
    expect(document.documentElement.classList.contains("vt-layout")).toBe(false)
  })

  it("skips motion for people who prefer reduced motion", () => {
    const { start } = installViewTransitions(true)
    const update = vi.fn()
    withLayoutTransition(update)
    expect(update).toHaveBeenCalledOnce()
    expect(start).not.toHaveBeenCalled()
  })

  it("names panels only while the transition runs", async () => {
    const { start, finish } = installViewTransitions()
    const update = vi.fn()
    withLayoutTransition(update, { anchor: "end" })
    expect(start).toHaveBeenCalledOnce()
    expect(update).toHaveBeenCalledOnce()
    expect(document.documentElement.classList.contains("vt-layout")).toBe(true)
    expect(document.documentElement.classList.contains("vt-anchor-end")).toBe(true)
    finish()
    await Promise.resolve()
    await Promise.resolve()
    expect(document.documentElement.className).toBe("")
  })
})

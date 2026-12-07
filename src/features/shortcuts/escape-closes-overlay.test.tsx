import { afterEach, describe, expect, it, vi } from "vitest"
import { installEscapeClosesOverlay } from "./escape-closes-overlay"

afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers() })

function press(key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  document.body.dispatchEvent(event)
  return event
}

describe("Escape closes the open overlay", () => {
  it("clicks the close button of a dialog that is still open after Escape", () => {
    vi.useFakeTimers()
    document.body.innerHTML = `<div data-slot="dialog-content" data-open><button data-slot="dialog-close"></button></div>`
    const close = vi.fn()
    document.querySelector("button")!.addEventListener("click", close)
    const dispose = installEscapeClosesOverlay()
    press("Escape")
    vi.advanceTimersByTime(100)
    expect(close).toHaveBeenCalledOnce()
    dispose()
  })

  it("leaves a dialog that closed itself alone", () => {
    vi.useFakeTimers()
    document.body.innerHTML = `<div data-slot="dialog-content" data-open><button data-slot="dialog-close"></button></div>`
    const close = vi.fn()
    document.querySelector("button")!.addEventListener("click", close)
    const dispose = installEscapeClosesOverlay()
    press("Escape")
    document.querySelector("div")!.removeAttribute("data-open")
    document.querySelector("div")!.setAttribute("data-closed", "")
    vi.advanceTimersByTime(100)
    expect(close).not.toHaveBeenCalled()
    dispose()
  })

  it("ignores Escape another handler took, and other keys", () => {
    vi.useFakeTimers()
    document.body.innerHTML = `<div data-slot="dialog-content" data-open><button data-slot="dialog-close"></button></div>`
    const close = vi.fn()
    document.querySelector("button")!.addEventListener("click", close)
    const dispose = installEscapeClosesOverlay()
    document.body.addEventListener("keydown", (event) => event.preventDefault(), { once: true })
    press("Escape")
    press("a")
    vi.advanceTimersByTime(100)
    expect(close).not.toHaveBeenCalled()
    dispose()
  })
})

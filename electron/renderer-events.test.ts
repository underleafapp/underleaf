import { describe, expect, it, vi } from "vitest"
import { createRendererEventPort } from "./renderer-events"

describe("renderer event port", () => {
  it("validates and forwards typed events to the active renderer", () => {
    const send = vi.fn()
    const events = createRendererEventPort(() => ({ send }))

    events.send("open-file-request", "/tmp/draft.underleaf")
    events.send("pty-close")

    expect(send).toHaveBeenNthCalledWith(1, "open-file-request", "/tmp/draft.underleaf")
    expect(send).toHaveBeenNthCalledWith(2, "pty-close", undefined)
  })

  it("does not emit while the renderer is unavailable", () => {
    const send = vi.fn()
    const events = createRendererEventPort(() => null)

    events.send("menu-action", "new-draft")

    expect(send).not.toHaveBeenCalled()
  })

  it("rejects malformed event payloads before Electron sees them", () => {
    const send = vi.fn()
    const events = createRendererEventPort(() => ({ send }))

    expect(() => events.send("open-file-request", 42 as never)).toThrow(
      'Invalid payload for "open-file-request"',
    )
    expect(send).not.toHaveBeenCalled()
  })
})

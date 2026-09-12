import { describe, expect, it, vi } from "vitest"
import { createDesktopCapabilities, type DesktopTransport } from "./desktop-capabilities"

function makeTransport(): DesktopTransport & { invoke: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn> } {
  return {
    invoke: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(() => () => undefined),
    openExternal: vi.fn().mockResolvedValue(undefined),
    authListenerReady: vi.fn().mockResolvedValue(undefined),
  }
}

describe("desktop capabilities", () => {
  it("maps feature operations to the validated command contract", async () => {
    const transport = makeTransport()
    const capabilities = createDesktopCapabilities(transport)

    await capabilities.files.read("/tmp/example.underleaf")
    await capabilities.terminal.resize(120, 30)
    await capabilities.code.cleanup("draft-1", "block-1")
    await capabilities.appearance.setTheme("dark")
    await capabilities.editor.setMenuState({ save: true })

    expect(transport.invoke).toHaveBeenNthCalledWith(
      1,
      "read_underleaf_file",
      { path: "/tmp/example.underleaf" },
    )
    expect(transport.invoke).toHaveBeenNthCalledWith(
      2,
      "resize_terminal",
      { cols: 120, rows: 30 },
    )
    expect(transport.invoke).toHaveBeenNthCalledWith(
      3,
      "cleanup_code_block",
      { draftId: "draft-1", blockId: "block-1" },
    )
    expect(transport.invoke).toHaveBeenNthCalledWith(4, "set_native_theme", { theme: "dark" })
    expect(transport.invoke).toHaveBeenNthCalledWith(5, "set_menu_state", { state: { save: true } })
  })

  it("exposes named event subscriptions instead of channel strings to features", () => {
    const transport = makeTransport()
    const capabilities = createDesktopCapabilities(transport)
    const callback = vi.fn()

    capabilities.events.onRunResult(callback)

    expect(transport.on).toHaveBeenCalledWith("run-result", callback)
  })
})

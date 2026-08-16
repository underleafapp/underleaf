import { describe, it, expect, vi } from "vitest"
import { buildTrayMenu, setupTray, type TrayLike } from "./tray.ts"

describe("buildTrayMenu", () => {
  const send = vi.fn()
  const showWindow = vi.fn()
  const quit = vi.fn()

  it("sends new-draft and open-file actions over the menu channel", () => {
    const items = buildTrayMenu(send, showWindow, quit)
    const newDraft = items.find((item) => item.label === "New Draft")
    ;(newDraft!.click as () => void)()
    expect(send).toHaveBeenCalledWith("new-draft")

    const open = items.find((item) => item.label === "Open…")
    ;(open!.click as () => void)()
    expect(send).toHaveBeenCalledWith("open-file")
  })

  it("wires show and quit", () => {
    const items = buildTrayMenu(send, showWindow, quit)
    const show = items.find((item) => item.label === "Show Underleaf")
    ;(show!.click as () => void)()
    expect(showWindow).toHaveBeenCalled()

    const q = items.find((item) => item.label === "Quit Underleaf")
    ;(q!.click as () => void)()
    expect(quit).toHaveBeenCalled()
  })
})

describe("setupTray", () => {
  it("builds the tray with tooltip, context menu, and click handler", () => {
    const tray: TrayLike = {
      setToolTip: vi.fn(),
      setContextMenu: vi.fn(),
      on: vi.fn(),
      destroy: vi.fn(),
    }
    const create = vi.fn().mockReturnValue(tray)
    const showWindow = vi.fn()

    const result = setupTray({
      create,
      icon: "icon.png",
      send: vi.fn(),
      showWindow,
      quit: vi.fn(),
    })

    expect(create).toHaveBeenCalledWith("icon.png", "Underleaf")
    expect(tray.setContextMenu).toHaveBeenCalled()
    expect(tray.on).toHaveBeenCalledWith("click", showWindow)
    expect(result).toBe(tray)
  })
})

describe("buildTrayMenu structure", () => {
  it("lays out labels and separators in order", () => {
    const items = buildTrayMenu(vi.fn(), vi.fn(), vi.fn())
    expect(items.map((item) => item.label ?? (item.type === "separator" ? "---" : "?"))).toEqual([
      "Show Underleaf",
      "---",
      "New Draft",
      "Open…",
      "---",
      "Quit Underleaf",
    ])
  })

  it("every clickable item is wired", () => {
    const send = vi.fn()
    const showWindow = vi.fn()
    const quit = vi.fn()
    const items = buildTrayMenu(send, showWindow, quit)
    for (const item of items) {
      if (typeof item.click === "function") (item.click as () => void)()
    }
    expect(showWindow).toHaveBeenCalledTimes(1)
    expect(quit).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(2)
  })
})

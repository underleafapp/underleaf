import { describe, it, expect, vi, afterEach } from "vitest"
import { render, cleanup } from "@testing-library/react"
import { ThemeShortcut } from "./theme-shortcut"

const mockSetTheme = vi.fn()
let mockTheme = "light"

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({
    theme: mockTheme,
    setTheme: mockSetTheme,
  }),
}))

function dispatchKey(init: KeyboardEventInit, target?: EventTarget) {
  const event = new KeyboardEvent("keydown", { cancelable: true, ...init })
  if (target) {
    Object.defineProperty(event, "target", { value: target })
  }
  document.dispatchEvent(event)
}

describe("ThemeShortcut", () => {
  afterEach(() => {
    cleanup()
    mockSetTheme.mockClear()
    mockTheme = "light"
  })

  it("renders null (no visible output)", () => {
    const { container } = render(<ThemeShortcut />)
    expect(container.firstChild).toBeNull()
  })

  describe("keyboard shortcut", () => {
    it("cycles from light to dark on ⌘⌥D", () => {
      mockTheme = "light"
      render(<ThemeShortcut />)
      dispatchKey({ key: "d", code: "KeyD", metaKey: true, altKey: true })
      expect(mockSetTheme).toHaveBeenCalledWith("dark")
    })

    it("cycles from dark to system on Ctrl+Alt+D", () => {
      mockTheme = "dark"
      render(<ThemeShortcut />)
      dispatchKey({ key: "d", code: "KeyD", ctrlKey: true, altKey: true })
      expect(mockSetTheme).toHaveBeenCalledWith("system")
    })

    it("cycles from system back to light", () => {
      mockTheme = "system"
      render(<ThemeShortcut />)
      dispatchKey({ key: "d", code: "KeyD", metaKey: true, altKey: true })
      expect(mockSetTheme).toHaveBeenCalledWith("light")
    })

    it("does not fire without the Alt modifier", () => {
      render(<ThemeShortcut />)
      dispatchKey({ key: "d", code: "KeyD" })
      dispatchKey({ key: "d", code: "KeyD", metaKey: true })
      dispatchKey({ key: "d", code: "KeyD", ctrlKey: true })
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("does not fire without the Cmd/Ctrl modifier", () => {
      render(<ThemeShortcut />)
      dispatchKey({ key: "d", code: "KeyD", altKey: true })
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("does not fire when Shift is held", () => {
      render(<ThemeShortcut />)
      dispatchKey({ key: "d", code: "KeyD", metaKey: true, altKey: true, shiftKey: true })
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("does not fire for non-'D' physical keys", () => {
      render(<ThemeShortcut />)
      dispatchKey({ key: "a", code: "KeyA", metaKey: true, altKey: true })
      dispatchKey({ key: "Escape", code: "Escape", metaKey: true, altKey: true })
      dispatchKey({ key: "Enter", code: "Enter", metaKey: true, altKey: true })
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("fires even when the target is an input", () => {
      render(<ThemeShortcut />)
      const input = document.createElement("input")
      dispatchKey({ key: "d", code: "KeyD", metaKey: true, altKey: true }, input)
      expect(mockSetTheme).toHaveBeenCalledWith("dark")
    })

    it("fires even when the target is a textarea", () => {
      render(<ThemeShortcut />)
      const textarea = document.createElement("textarea")
      dispatchKey({ key: "d", code: "KeyD", metaKey: true, altKey: true }, textarea)
      expect(mockSetTheme).toHaveBeenCalledWith("dark")
    })

    it("fires even when the target is a select", () => {
      render(<ThemeShortcut />)
      const select = document.createElement("select")
      dispatchKey({ key: "d", code: "KeyD", metaKey: true, altKey: true }, select)
      expect(mockSetTheme).toHaveBeenCalledWith("dark")
    })
  })

  it("removes event listener on unmount", () => {
    const addSpy = vi.spyOn(document, "addEventListener")
    const removeSpy = vi.spyOn(document, "removeEventListener")

    const { unmount } = render(<ThemeShortcut />)
    expect(addSpy).toHaveBeenCalledWith("keydown", expect.any(Function), undefined)

    unmount()
    expect(removeSpy).toHaveBeenCalledWith("keydown", expect.any(Function), undefined)

    addSpy.mockRestore()
    removeSpy.mockRestore()
  })

  it("prevents default on the keydown event", () => {
    render(<ThemeShortcut />)
    const event = new KeyboardEvent("keydown", {
      key: "d",
      code: "KeyD",
      metaKey: true,
      altKey: true,
      cancelable: true,
    })
    const preventDefaultSpy = vi.spyOn(event, "preventDefault")
    document.dispatchEvent(event)
    expect(preventDefaultSpy).toHaveBeenCalled()
  })
})

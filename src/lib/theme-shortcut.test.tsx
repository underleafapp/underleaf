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

function dispatchKey(key: string, target?: EventTarget) {
  const event = new KeyboardEvent("keydown", { key, cancelable: true })
  if (target) {
    Object.defineProperty(event, "target", { value: target })
  }
  document.dispatchEvent(event)
}

describe("ThemeShortcut", () => {
  afterEach(() => {
    cleanup()
    mockSetTheme.mockClear()
  })

  it("renders null (no visible output)", () => {
    const { container } = render(<ThemeShortcut />)
    expect(container.firstChild).toBeNull()
  })

  describe("keyboard shortcut", () => {
    it("cycles from light to dark on 'd' keypress", () => {
      mockTheme = "light"
      render(<ThemeShortcut />)
      dispatchKey("d")
      expect(mockSetTheme).toHaveBeenCalledWith("dark")
    })

    it("cycles from dark to system", () => {
      mockTheme = "dark"
      render(<ThemeShortcut />)
      dispatchKey("d")
      expect(mockSetTheme).toHaveBeenCalledWith("system")
    })

    it("cycles from system back to light", () => {
      mockTheme = "system"
      render(<ThemeShortcut />)
      dispatchKey("d")
      expect(mockSetTheme).toHaveBeenCalledWith("light")
    })

    it("does not fire when modifier keys are held", () => {
      render(<ThemeShortcut />)
      const modEvent = (mod: Partial<KeyboardEventInit>) => {
        const e = new KeyboardEvent("keydown", { key: "d", cancelable: true, ...mod })
        document.dispatchEvent(e)
      }
      modEvent({ ctrlKey: true })
      modEvent({ metaKey: true })
      modEvent({ altKey: true })
      modEvent({ shiftKey: true })
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("does not fire for non-'d' keys", () => {
      render(<ThemeShortcut />)
      dispatchKey("a")
      dispatchKey("Escape")
      dispatchKey("Enter")
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("does not fire when target is INPUT", () => {
      render(<ThemeShortcut />)
      const input = document.createElement("input")
      dispatchKey("d", input)
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("does not fire when target is TEXTAREA", () => {
      render(<ThemeShortcut />)
      const textarea = document.createElement("textarea")
      dispatchKey("d", textarea)
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

    it("does not fire when target is SELECT", () => {
      render(<ThemeShortcut />)
      const select = document.createElement("select")
      dispatchKey("d", select)
      expect(mockSetTheme).not.toHaveBeenCalled()
    })

  })

  it("removes event listener on unmount", () => {
    const addSpy = vi.spyOn(document, "addEventListener")
    const removeSpy = vi.spyOn(document, "removeEventListener")

    const { unmount } = render(<ThemeShortcut />)
    expect(addSpy).toHaveBeenCalledWith("keydown", expect.any(Function))

    unmount()
    expect(removeSpy).toHaveBeenCalledWith("keydown", expect.any(Function))

    addSpy.mockRestore()
    removeSpy.mockRestore()
  })

  it("prevents default on the keydown event", () => {
    render(<ThemeShortcut />)
    const event = new KeyboardEvent("keydown", { key: "d", cancelable: true })
    const preventDefaultSpy = vi.spyOn(event, "preventDefault")
    document.dispatchEvent(event)
    expect(preventDefaultSpy).toHaveBeenCalled()
  })
})

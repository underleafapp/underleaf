import { describe, expect, it, vi } from "vitest"
import { createBrowserWindowFactory, type DesktopWindow } from "./window-factory.ts"

function fakeWindow(): DesktopWindow & { emit(target: "ready-to-show" | "closed" | "did-finish-load"): void } {
  const windowEvents = new Map<string, () => void>()
  const webContents = {
    on: vi.fn((event: string, listener: (...args: any[]) => void) => { windowEvents.set(`web:${event}`, listener as () => void) }),
    once: vi.fn((event: string, listener: (...args: any[]) => void) => { windowEvents.set(`web:${event}`, listener as () => void) }),
    setWindowOpenHandler: vi.fn(),
    replaceMisspelling: vi.fn(),
    session: { addWordToSpellCheckerDictionary: vi.fn() },
    cut: vi.fn(),
    copy: vi.fn(),
    paste: vi.fn(),
    selectAll: vi.fn(),
  }
  return {
    webContents,
    show: vi.fn(),
    loadFile: vi.fn(),
    loadURL: vi.fn(),
    on: vi.fn((event: string, listener: (...args: any[]) => void) => { windowEvents.set(event, listener as () => void) }),
    once: vi.fn((event: string, listener: (...args: any[]) => void) => { windowEvents.set(event, listener as () => void) }),
    emit: (target) => windowEvents.get(target === "did-finish-load" ? "web:did-finish-load" : target)?.(),
  }
}

describe("browser window factory", () => {
  it("creates a sandboxed window and wires security/lifecycle callbacks", () => {
    const window = fakeWindow()
    const ready = vi.fn()
    const closed = vi.fn()
    const factory = createBrowserWindowFactory({
      create: vi.fn(() => window),
      packaged: false,
      packagedRendererPath: "/app/index.html",
      rendererUrl: "http://127.0.0.1:5173",
      trustedRendererUrl: "http://127.0.0.1:5173",
      preloadPath: "/app/preload.cjs",
      isMac: false,
      isTrustedNavigation: (url) => url.startsWith("http://127.0.0.1:5173"),
      externalHttpUrl: (url) => url.startsWith("https:") ? url : null,
      openExternal: vi.fn(),
      onReadyToShow: ready,
      onRendererReady: vi.fn(),
      onStartLoading: vi.fn(),
      onClosed: closed,
    })
    factory()
    expect(window.loadURL).toHaveBeenCalledWith("http://127.0.0.1:5173")
    expect(window.webContents.setWindowOpenHandler).toHaveBeenCalled()
    window.emit("ready-to-show")
    window.emit("closed")
    expect(window.show).toHaveBeenCalledOnce()
    expect(ready).toHaveBeenCalledWith(window)
    expect(closed).toHaveBeenCalledWith(window)
  })
})

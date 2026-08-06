import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { invoke, on, openExternal } from "./desktop-bridge"

const api = {
  invoke: vi.fn(),
  on: vi.fn(),
  openExternal: vi.fn(),
  version: "1.0.0",
  platform: "darwin",
}

beforeEach(() => {
  vi.clearAllMocks()
  delete (window as any).underleafDesktop
})

afterEach(() => {
  delete (window as any).underleafDesktop
})

describe("desktop-bridge", () => {
  describe("invoke", () => {
    it("throws when not in desktop", async () => {
      await expect(invoke("read_underleaf_file")).rejects.toThrow("outside the desktop app")
    })

    it("forwards command and args to the desktop api", async () => {
      ;(window as any).underleafDesktop = api
      api.invoke.mockResolvedValue("payload")
      await expect(invoke("read_underleaf_file", { path: "/x" })).resolves.toBe("payload")
      expect(api.invoke).toHaveBeenCalledWith("read_underleaf_file", { path: "/x" })
    })
  })

  describe("on", () => {
    it("returns a no-op unsubscribe when not in desktop", () => {
      const unsub = on("menu-action", () => {})
      expect(unsub).toBeTypeOf("function")
      expect(() => unsub()).not.toThrow()
    })

    it("subscribes and returns an unsubscribe function", () => {
      ;(window as any).underleafDesktop = api
      const cb = vi.fn()
      const unsubscribe = vi.fn()
      api.on.mockReturnValue(unsubscribe)
      const unsub = on("pty-output", cb)
      expect(api.on).toHaveBeenCalledWith("pty-output", expect.any(Function))
      expect(api.on.mock.calls[0][1]).toBe(cb)
      unsub()
      expect(unsubscribe).toHaveBeenCalled()
    })
  })

  describe("openExternal", () => {
    it("falls back to window.open when not in desktop", () => {
      const openSpy = vi.fn()
      vi.stubGlobal("window", { ...window, open: openSpy })
      openExternal("https://example.com")
      expect(openSpy).toHaveBeenCalledWith("https://example.com", "_blank")
      vi.unstubAllGlobals()
    })

    it("delegates to the desktop api", async () => {
      ;(window as any).underleafDesktop = api
      api.openExternal.mockResolvedValue(undefined)
      await openExternal("https://example.com")
      expect(api.openExternal).toHaveBeenCalledWith("https://example.com")
    })
  })
})

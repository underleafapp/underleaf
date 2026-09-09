import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { authListenerReady, invoke, on, openExternal } from "./desktop-bridge"

const api = {
  invoke: vi.fn(),
  on: vi.fn(),
  openExternal: vi.fn(),
  authListenerReady: vi.fn(),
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

    it("propagates rejections from the desktop api", async () => {
      ;(window as any).underleafDesktop = api
      api.invoke.mockRejectedValue(new Error("Access denied"))
      await expect(invoke("read_underleaf_file", { path: "/etc/passwd" })).rejects.toThrow(
        "Access denied",
      )
    })

    it("propagates non-Error rejections", async () => {
      ;(window as any).underleafDesktop = api
      api.invoke.mockRejectedValue("boom")
      await expect(invoke("read_underleaf_file")).rejects.toBe("boom")
    })

    it("passes args through unchanged, including undefined", async () => {
      ;(window as any).underleafDesktop = api
      api.invoke.mockResolvedValue(undefined)
      await invoke("start_terminal")
      expect(api.invoke).toHaveBeenCalledWith("start_terminal", undefined)
    })

    it("throws when the bridge exists but invoke is not a function", async () => {
      ;(window as any).underleafDesktop = { invoke: "nope" }
      await expect(invoke("read_underleaf_file")).rejects.toThrow(TypeError)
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

    it("propagates bridge errors when subscribing", () => {
      ;(window as any).underleafDesktop = api
      api.on.mockImplementation(() => {
        throw new Error("blocked channel")
      })
      expect(() => on("evil-channel", () => {})).toThrow("blocked channel")
    })
  })

  describe("openExternal", () => {
    it("falls back to window.open when not in desktop", () => {
      const popup: Pick<Window, "opener"> = { opener: window }
      const openSpy = vi.fn(() => popup)
      vi.stubGlobal("window", { ...window, open: openSpy })
      openExternal("https://example.com")
      expect(openSpy).toHaveBeenCalledWith("https://example.com", "_blank", "noopener,noreferrer")
      expect(popup.opener).toBeNull()
      vi.unstubAllGlobals()
    })

    it("delegates to the desktop api", async () => {
      ;(window as any).underleafDesktop = api
      api.openExternal.mockResolvedValue(undefined)
      await openExternal("https://example.com")
      expect(api.openExternal).toHaveBeenCalledWith("https://example.com")
    })

    it("propagates rejections from the desktop api", async () => {
      ;(window as any).underleafDesktop = api
      api.openExternal.mockRejectedValue(new Error("no handler"))
      await expect(openExternal("https://example.com")).rejects.toThrow("no handler")
    })

    it("rejects when the bridge has no openExternal function", async () => {
      ;(window as any).underleafDesktop = { invoke: vi.fn(), on: vi.fn() }
      await expect(openExternal("https://example.com")).rejects.toThrow(TypeError)
    })
  })

  it("acknowledges the auth callback listener only in desktop mode", async () => {
    await expect(authListenerReady()).resolves.toBeUndefined()
    ;(window as any).underleafDesktop = api
    api.authListenerReady.mockResolvedValue(undefined)
    await authListenerReady()
    expect(api.authListenerReady).toHaveBeenCalledOnce()
  })
})

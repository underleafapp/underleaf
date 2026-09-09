import { describe, it, expect, vi, beforeEach, type Mock } from "vitest"

const { contextBridge, ipcRenderer } = vi.hoisted(() => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: {
    invoke: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn(),
  },
}))

vi.mock("electron", () => ({ contextBridge, ipcRenderer }))

import "./preload.ts"

const exposeInMainWorldMock = contextBridge.exposeInMainWorld as unknown as Mock
const exposed = exposeInMainWorldMock.mock.calls[0] as [string, unknown]

describe("preload bridge", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("exposes the bridge as window.underleafDesktop", () => {
    expect(exposed[0]).toBe("underleafDesktop")
    expect(exposed[1]).toEqual(expect.any(Object))
  })

  it("exposes the host platform for renderer-side detection", () => {
    const api = exposed[1] as { platform: string }
    expect(api.platform).toBe(process.platform)
  })

  it("invoke forwards to the desktop:invoke channel", async () => {
    const api = exposed[1] as {
      invoke: (cmd: string, args?: unknown) => Promise<unknown>
      on: (channel: string, cb: (payload: unknown) => void) => () => void
      openExternal: (url: string) => Promise<unknown>
      authListenerReady: () => Promise<unknown>
    }
    ipcRenderer.invoke.mockResolvedValue("result")
    await expect(api.invoke("run_code_block", { code: "x" })).resolves.toBe("result")
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("desktop:invoke", "run_code_block", { code: "x" })
  })

  it("on subscribes and returns an unsubscribe function", () => {
    const api = exposed[1] as { on: (channel: string, cb: (payload: unknown) => void) => () => void }
    const cb = vi.fn()
    const unsubscribe = api.on("pty-output", cb)
    const listener = ipcRenderer.on.mock.calls[0][1]
    listener({}, "base64data")
    expect(cb).toHaveBeenCalledWith("base64data")
    expect(ipcRenderer.on).toHaveBeenCalledWith("pty-output", expect.any(Function))

    unsubscribe()
    expect(ipcRenderer.removeListener).toHaveBeenCalledWith("pty-output", listener)
  })

  it("allows only whitelisted channels", () => {
    const api = exposed[1] as { on: (channel: string, cb: (payload: unknown) => void) => () => void }
    for (const channel of ["pty-output", "pty-close", "menu-action", "open-file-request", "auth-complete"]) {
      expect(() => api.on(channel, () => {})).not.toThrow()
    }
    expect(() => api.on("desktop:invoke", () => {})).toThrow("Blocked channel: desktop:invoke")
    expect(() => api.on("", () => {})).toThrow("Blocked channel: ")
    expect(ipcRenderer.on).toHaveBeenCalledTimes(5)
  })

  it("rejects non-string channels", () => {
    const api = exposed[1] as { on: (channel: unknown, cb: (payload: unknown) => void) => () => void }
    expect(() => api.on(null, () => {})).toThrow("Blocked channel: null")
    expect(() => api.on(undefined, () => {})).toThrow("Blocked channel: undefined")
    expect(() => api.on(42, () => {})).toThrow("Blocked channel: 42")
    expect(() => api.on(Symbol("x"), () => {})).toThrow()
  })

  it("unsubscribing twice removes the same listener twice", () => {
    const api = exposed[1] as { on: (channel: string, cb: (payload: unknown) => void) => () => void }
    const unsubscribe = api.on("pty-output", () => {})
    unsubscribe()
    unsubscribe()
    expect(ipcRenderer.removeListener).toHaveBeenCalledTimes(2)
  })

  it("forwards invoke rejections to the renderer", async () => {
    const api = exposed[1] as { invoke: (cmd: string, args?: unknown) => Promise<unknown> }
    ipcRenderer.invoke.mockRejectedValueOnce(new Error("Access denied"))
    await expect(api.invoke("read_underleaf_file", { path: "/etc/passwd" })).rejects.toThrow(
      "Access denied",
    )
  })

  it("openExternal goes through the desktop:invoke whitelist", async () => {
    const api = exposed[1] as { openExternal: (url: string) => Promise<unknown> }
    await api.openExternal("https://example.com")
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("desktop:invoke", "open_external", { url: "https://example.com" })
  })

  it("acknowledges auth listener installation over its dedicated IPC channel", async () => {
    const api = exposed[1] as { authListenerReady: () => Promise<unknown> }
    await api.authListenerReady()
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("desktop:auth-listener-ready")
  })
})

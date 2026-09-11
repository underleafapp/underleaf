import { describe, expect, it, vi } from "vitest"
import {
  createClipboardPort,
  createDownloadPort,
  createOnlinePort,
  createPageLifecyclePort,
  createStoragePort,
} from "./browser-ports"

describe("browser capability ports", () => {
  it("wraps storage failures as safe no-ops", () => {
    const storage = createStoragePort({
      getItem: () => { throw new Error("blocked") },
      setItem: () => { throw new Error("blocked") },
      removeItem: () => { throw new Error("blocked") },
    })
    expect(storage.getItem("key")).toBeNull()
    expect(() => storage.setItem("key", "value")).not.toThrow()
    expect(() => storage.removeItem("key")).not.toThrow()
  })

  it("subscribes and unsubscribes to online state changes", () => {
    const listeners = new Map<string, EventListener>()
    const target = {
      navigator: { onLine: false },
      addEventListener: (type: "online" | "offline", listener: EventListener) => listeners.set(type, listener),
      removeEventListener: (type: "online" | "offline") => { listeners.delete(type) },
    }
    const listener = vi.fn()
    const port = createOnlinePort(target)
    expect(port.isOnline()).toBe(false)
    const unsubscribe = port.subscribe(listener)
    listeners.get("online")?.(new Event("online"))
    expect(listener).toHaveBeenCalledOnce()
    unsubscribe()
    expect(listeners.size).toBe(0)
  })

  it("exposes clipboard availability through an injected adapter", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    await createClipboardPort({ writeText }).writeText("hello")
    expect(writeText).toHaveBeenCalledWith("hello")
    await expect(createClipboardPort({}).writeText("hello")).rejects.toThrow("unavailable")
  })

  it("downloads a blob and revokes its object URL after the click", () => {
    const click = vi.fn()
    const createObjectURL = vi.fn(() => "blob:test")
    const revokeObjectURL = vi.fn()
    const schedule = vi.fn((callback: () => void) => callback())
    createDownloadPort({
      document: { createElement: () => ({ href: "", download: "", click }) },
      url: { createObjectURL, revokeObjectURL },
      setTimeout: schedule,
    }).downloadBlob(new Blob(["hello"]), "hello.txt")
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(click).toHaveBeenCalledOnce()
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 0)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test")
  })

  it("does not require window when download dependencies are injected", async () => {
    const click = vi.fn()
    const revokeObjectURL = vi.fn()
    const originalWindow = globalThis.window
    vi.stubGlobal("window", undefined)
    try {
      createDownloadPort({
        document: { createElement: () => ({ href: "", download: "", click }) },
        url: { createObjectURL: () => "blob:ssr", revokeObjectURL },
      }).downloadBlob(new Blob(["hello"]), "hello.txt")
      await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
      expect(click).toHaveBeenCalledOnce()
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:ssr")
    } finally {
      vi.stubGlobal("window", originalWindow)
    }
  })

  it("routes page lifecycle events to the right host targets", () => {
    const documentTarget = new EventTarget()
    const windowTarget = new EventTarget()
    const visibility = vi.fn()
    const beforeUnload = vi.fn()
    const port = createPageLifecyclePort({ document: documentTarget, window: windowTarget })
    const unsubscribeVisibility = port.subscribe("visibilitychange", visibility)
    const unsubscribeBeforeUnload = port.subscribe("beforeunload", beforeUnload)
    documentTarget.dispatchEvent(new Event("visibilitychange"))
    windowTarget.dispatchEvent(new Event("beforeunload"))
    expect(visibility).toHaveBeenCalledOnce()
    expect(beforeUnload).toHaveBeenCalledOnce()
    unsubscribeVisibility()
    unsubscribeBeforeUnload()
    documentTarget.dispatchEvent(new Event("visibilitychange"))
    expect(visibility).toHaveBeenCalledOnce()
  })
})

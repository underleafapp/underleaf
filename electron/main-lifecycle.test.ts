import { describe, expect, it, vi } from "vitest"
import { startMainLifecycle, type AppLifecyclePort, type PreventableEvent } from "./main-lifecycle.ts"

type Listener = (...args: unknown[]) => void

function createApp(overrides: Partial<{
  isMac: boolean
  isPackaged: boolean
  lock: boolean
}> = {}) {
  const handlers = new Map<string, Listener>()
  const app: AppLifecyclePort = {
    requestSingleInstanceLock: vi.fn(() => overrides.lock ?? true),
    quit: vi.fn(),
    whenReady: vi.fn(() => Promise.resolve()),
    setAsDefaultProtocolClient: vi.fn(() => true),
    onSecondInstance: vi.fn((listener) => {
      handlers.set("second-instance", (argv) => listener(argv as string[]))
    }),
    onOpenFile: vi.fn((listener) => {
      handlers.set("open-file", (event, filePath) => listener(event as PreventableEvent, filePath as string))
    }),
    onOpenUrl: vi.fn((listener) => {
      handlers.set("open-url", (event, url) => listener(event as PreventableEvent, url as string))
    }),
    onWindowAllClosed: vi.fn((listener) => {
      handlers.set("window-all-closed", listener)
    }),
    onActivate: vi.fn((listener) => {
      handlers.set("activate", listener)
    }),
    onWillQuit: vi.fn((listener) => {
      handlers.set("will-quit", listener)
    }),
  }
  return {
    app,
    fire(event: string, ...args: unknown[]) {
      const listener = handlers.get(event)
      if (!listener) throw new Error(`No listener registered for ${event}`)
      ;(listener as unknown as (...values: unknown[]) => void)(...args)
    },
  }
}

function lifecycle(overrides: Parameters<typeof createApp>[0] = {}) {
  const fake = createApp(overrides)
  const calls: string[] = []
  const handleArgvTarget = vi.fn((target: string) => calls.push(`target:${target}`))
  const deps = {
    app: fake.app,
    isMac: overrides.isMac ?? false,
    isPackaged: overrides.isPackaged ?? false,
    protocol: "underleaf",
    argv: () => ["electron", "underleaf://startup"],
    findArgvTarget: (argv: string[]) => argv.find((value) => value.includes("://") || value.endsWith(".underleaf")) ?? null,
    handleArgvTarget,
    openFile: vi.fn((filePath: string) => calls.push(`file:${filePath}`)),
    openUrl: vi.fn((url: string) => calls.push(`url:${url}`)),
    showAndFocus: vi.fn(() => calls.push("focus")),
    initializeReady: vi.fn(() => { calls.push("ready") }),
    createWindow: vi.fn(() => { calls.push("window") }),
    drainPendingOpenFiles: vi.fn(() => { calls.push("drain") }),
    dispose: vi.fn(() => { calls.push("dispose") }),
    warn: vi.fn(),
  }
  return { ...fake, calls, handleArgvTarget, deps }
}

describe("main process lifecycle", () => {
  it("stops startup when another instance owns the lock", () => {
    const state = lifecycle({ lock: false })

    const result = startMainLifecycle(state.deps)

    expect(result.hasSingleInstanceLock).toBe(false)
    expect(state.deps.app.quit).toHaveBeenCalledOnce()
    expect(state.deps.app.whenReady).not.toHaveBeenCalled()
    expect(state.deps.createWindow).not.toHaveBeenCalled()
  })

  it("orders ready initialization, protocol registration, window creation, and drains", async () => {
    const state = lifecycle({ isPackaged: true })

    startMainLifecycle(state.deps)
    await Promise.resolve()
    await Promise.resolve()

    expect(state.calls).toEqual(["ready", "window", "target:underleaf://startup", "drain"])
    expect(state.deps.app.setAsDefaultProtocolClient).toHaveBeenCalledWith("underleaf")
  })

  it("wires native open, activation, second-instance, and quit events", () => {
    const state = lifecycle()
    startMainLifecycle(state.deps)
    const event = { preventDefault: vi.fn() }

    state.fire("open-file", event, "/tmp/example.underleaf")
    state.fire("open-url", event, "underleaf://callback")
    state.fire("second-instance", ["electron", "/tmp/second.underleaf"])
    state.fire("activate")
    state.fire("window-all-closed")
    state.fire("will-quit")

    expect(event.preventDefault).toHaveBeenCalledTimes(2)
    expect(state.deps.openFile).toHaveBeenCalledWith("/tmp/example.underleaf")
    expect(state.deps.openUrl).toHaveBeenCalledWith("underleaf://callback")
    expect(state.handleArgvTarget).toHaveBeenCalledWith("/tmp/second.underleaf")
    expect(state.deps.showAndFocus).toHaveBeenCalledTimes(2)
    expect(state.deps.app.quit).toHaveBeenCalledOnce()
    expect(state.calls).toEqual([
      "file:/tmp/example.underleaf",
      "url:underleaf://callback",
      "focus",
      "target:/tmp/second.underleaf",
      "focus",
      "dispose",
    ])
  })

  it("keeps the process alive after the last macOS window closes", () => {
    const state = lifecycle({ isMac: true })
    startMainLifecycle(state.deps)

    state.fire("window-all-closed")

    expect(state.deps.app.quit).not.toHaveBeenCalled()
  })
})

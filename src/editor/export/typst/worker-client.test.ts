import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { compileInWorker, prepareDocumentInWorker, resetTypstWorker, warmTypstWorker } from "./worker-client"
import { useCompileStore } from "@/lib/compile-store"
import { CompileError } from "@/lib/compile-errors"

class TestWorker {
  static instances: TestWorker[] = []
  listeners = new Map<string, (event: any) => void>()
  postMessage = vi.fn()
  terminate = vi.fn()
  constructor() { TestWorker.instances.push(this) }
  addEventListener(name: string, callback: (event: any) => void) { this.listeners.set(name, callback) }
  emit(data: unknown) { this.listeners.get("message")?.({ data }) }
}
const latest = () => TestWorker.instances.at(-1)!

beforeEach(() => { vi.stubGlobal("Worker", TestWorker); TestWorker.instances = []; useCompileStore.getState().resetCompile() })
afterEach(() => { resetTypstWorker(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe("isolated PDF worker client", () => {
  it("forwards download progress from the worker realm", async () => {
    const warming = warmTypstWorker()
    const instance = latest()
    const id = instance.postMessage.mock.calls[0][0].id
    instance.emit({ type: "engine_state", status: "loading", progress: 0.5 })
    expect(useCompileStore.getState()).toMatchObject({ engineStatus: "loading", engineProgress: 0.5 })
    instance.emit({ id, ok: true })
    await warming
  })

  it("keeps source locations and timing on worker compilation errors", async () => {
    const compiling = compileInWorker("bad source")
    await Promise.resolve()
    const instance = latest()
    const id = instance.postMessage.mock.calls[0][0].id
    const sourceMap = [{ blockId: "bad-node", startLine: 3, endLine: 8 }]
    instance.emit({ id, ok: false, error: { name: "CompileError", message: "Bad math", kind: "typst", sourceMap, elapsedMs: 50, diagnostics: [{ severity: "error", message: "Unknown symbol" }] } })
    await expect(compiling).rejects.toMatchObject({ sourceMap, elapsedMs: 50, kind: "typst" })
  })

  it("does not spawn a worker for an already cancelled request", async () => {
    const controller = new AbortController(); controller.abort()
    await expect(prepareDocumentInWorker([], {}, [], controller.signal)).rejects.toMatchObject({ name: "AbortError" })
    expect(TestWorker.instances).toHaveLength(0)
  })

  it("clears a started request watchdog when cancellation is acknowledged", async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const request = prepareDocumentInWorker([], {}, [], controller.signal)
    const instance = latest()
    const id = instance.postMessage.mock.calls[0][0].id
    instance.emit({ type: "started", id })
    controller.abort()
    await expect(request).rejects.toMatchObject({ name: "AbortError" })
    expect(instance.postMessage).toHaveBeenLastCalledWith({ type: "cancel", id })

    instance.emit({ id, ok: false, error: { name: "AbortError", message: "Compilation aborted" } })
    await vi.advanceTimersByTimeAsync(120_001)
    expect(instance.terminate).not.toHaveBeenCalled()
  })

  it("recovers a frozen worker even if the active request was cancelled", async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const request = prepareDocumentInWorker([], {}, [], controller.signal)
    const instance = latest()
    const id = instance.postMessage.mock.calls[0][0].id
    instance.emit({ type: "started", id })
    const rejected = expect(request).rejects.toMatchObject({ name: "AbortError" })
    controller.abort()
    await rejected
    const queued = warmTypstWorker()
    const queuedRejected = expect(queued).rejects.toBeInstanceOf(CompileError)
    await vi.advanceTimersByTimeAsync(120_000)
    await queuedRejected
    expect(instance.terminate).toHaveBeenCalledOnce()
    const retry = warmTypstWorker()
    const fresh = latest()
    expect(fresh).not.toBe(instance)
    instance.listeners.get("error")?.({})
    fresh.emit({ id: fresh.postMessage.mock.calls[0][0].id, ok: true })
    await retry
  })
})

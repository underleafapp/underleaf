import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ compile: vi.fn(), equation: vi.fn(), warm: vi.fn(async () => {}) }))
vi.mock("@/lib/typst", () => ({ compileToPdf: mocks.compile, compileEquationPreview: mocks.equation, warmTypstEngine: mocks.warm }))

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r }); return { promise, resolve } }
beforeEach(() => vi.resetModules())
afterEach(() => vi.unstubAllGlobals())

describe("PDF worker scheduling", () => {
  it("preserves exports and every equation preview while cancelling only the requested queued item", async () => {
    const active = deferred<any>()
    mocks.compile.mockReturnValueOnce(active.promise).mockResolvedValue({ pdf: new Uint8Array([1]), diagnostics: [], elapsedMs: 1 })
    mocks.equation.mockResolvedValue(new Uint8Array([2]))
    const scope = { onmessage: null as any, postMessage: vi.fn() }
    vi.stubGlobal("self", scope)
    await import("./compile-worker")
    const send = (data: any) => scope.onmessage({ data })
    send({ type: "compile", id: 1, source: "preview", images: [] })
    send({ type: "compile", id: 2, source: "export", images: [] })
    send({ type: "compile", id: 3, source: "obsolete", images: [] })
    send({ type: "equation", id: 4, equation: "x", isBlock: true })
    send({ type: "equation", id: 5, equation: "y", isBlock: true })
    send({ type: "cancel", id: 3 })
    expect(mocks.compile.mock.calls[0][2].aborted).toBe(false)
    active.resolve({ pdf: new Uint8Array([1]), diagnostics: [], elapsedMs: 1 })
    await vi.waitFor(() => expect(scope.postMessage.mock.calls.filter(([response]) => response.ok).map(([response]) => response.id)).toEqual([1, 2, 4, 5]))
    expect(mocks.compile.mock.calls.map(([source]) => source)).toEqual(["preview", "export"])

    const boundedActive = deferred<any>()
    mocks.compile.mockReturnValueOnce(boundedActive.promise)
    send({ type: "compile", id: 10, source: "active", images: [] })
    for (let id = 11; id <= 18; id += 1) send({ type: "compile", id, source: `queued-${id}`, images: [] })
    send({ type: "compile", id: 19, source: "overflow", images: [] })
    expect(scope.postMessage.mock.calls.some(([response]) => response.id === 19
      && response.ok === false
      && response.error?.name === "QueueFullError"
      && response.error.message.includes("queue is busy"))).toBe(true)
    boundedActive.resolve({ pdf: new Uint8Array([3]), diagnostics: [], elapsedMs: 1 })
    await vi.waitFor(() => expect(mocks.compile.mock.calls.map(([source]) => source)).toEqual([
      "preview", "export", "active", "queued-11", "queued-12", "queued-13",
      "queued-14", "queued-15", "queued-16", "queued-17", "queued-18",
    ]))
  })

  it("drops malformed inbound envelopes before they can start work", async () => {
    const scope = { onmessage: null as any, postMessage: vi.fn() }
    vi.stubGlobal("self", scope)
    await import("./compile-worker")
    scope.onmessage({ data: { type: "compile", id: "not-a-number", source: "bad", images: [] } })
    scope.onmessage({ data: { type: "engine_state", id: 1, status: "ready" } })
    expect(scope.postMessage).not.toHaveBeenCalled()
  })
})

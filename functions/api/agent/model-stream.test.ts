import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ stream: vi.fn() }))
vi.mock("@google/genai", () => ({ GoogleGenAI: class { models = { generateContentStream: mocks.stream } } }))
import { streamGemini } from "./model"
const params = () => ({ provider: "gemini" as const, modelName: "gemini-test", systemPrompt: "system", messages: [], tools: [], apiKey: "test", logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any, onChunk: vi.fn(async () => {}) })
beforeEach(() => { mocks.stream.mockReset() })
afterEach(() => { vi.useRealTimers() })

describe("Gemini stream deadlines", () => {
  it("bounds a provider that never opens a stream", async () => {
    vi.useFakeTimers()
    mocks.stream.mockReturnValue(new Promise(() => {}))
    const result = streamGemini(params())
    const rejected = expect(result).rejects.toMatchObject({ name: "MODEL_TIMEOUT" })
    await vi.waitFor(() => expect(mocks.stream).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(120_000)
    await rejected
    expect(mocks.stream.mock.calls[0][0].config.abortSignal.aborted).toBe(true)
  })
  it("cancels while waiting for a chunk without waiting for the silence deadline", async () => {
    let started!: () => void
    const reading = new Promise<void>((resolve) => { started = resolve })
    mocks.stream.mockResolvedValue({ [Symbol.asyncIterator]() { return { next: () => { started(); return new Promise(() => {}) } } } })
    const controller = new AbortController()
    const result = streamGemini({ ...params(), signal: controller.signal })
    const rejected = expect(result).rejects.toMatchObject({ code: "AGENT_ABORTED" })
    await reading
    controller.abort()
    await rejected
  })
  it("accepts empty-argument tools", async () => {
    mocks.stream.mockResolvedValue((async function* () { yield { functionCalls: [{ id: "compile", name: "compileDocument" }] } })())
    const result = await streamGemini(params())
    expect(result.toolCalls).toEqual([{ id: "compile", name: "compileDocument", args: {} }])
  })

  it("deduplicates anonymous function calls repeated across chunks", async () => {
    mocks.stream.mockResolvedValue((async function* () {
      yield { functionCalls: [{ name: "compileDocument", args: {} }] }
      yield { functionCalls: [{ name: "compileDocument", args: {} }] }
    })())
    const result = await streamGemini(params())
    expect(result.toolCalls).toHaveLength(1)
  })
})

import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ create: vi.fn() }))

vi.mock("openai", () => ({
  default: class OpenAI {
    responses = { create: mocks.create }
    chat = { completions: { create: vi.fn() } }
  },
}))

import { streamOpenAI } from "./openai"

const params = () => ({
  provider: "openai" as const,
  modelName: "gpt-5.4-mini",
  systemPrompt: "system",
  messages: [],
  tools: [],
  apiKey: "test",
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any,
  onChunk: vi.fn(async () => {}),
})

beforeEach(() => mocks.create.mockReset())

describe("OpenAI Responses terminal events", () => {
  it("rejects response.failed even after streamed text instead of returning partial success", async () => {
    mocks.create.mockResolvedValue((async function* () {
      yield { type: "response.output_text.delta", delta: "partial" }
      yield { type: "response.failed", response: { error: { message: "provider failed" } } }
    })())

    await expect(streamOpenAI(params())).rejects.toThrow("provider failed")
  })

  it("rejects EOF without a terminal response event instead of treating partial text as complete", async () => {
    mocks.create.mockResolvedValue((async function* () {
      yield { type: "response.output_text.delta", delta: "partial" }
    })())

    await expect(streamOpenAI(params())).rejects.toThrow("ended before a terminal response event")
  })

  it("accepts a completed terminal event", async () => {
    mocks.create.mockResolvedValue((async function* () {
      yield { type: "response.output_text.delta", delta: "complete" }
      yield { type: "response.completed", response: { status: "completed" } }
    })())

    await expect(streamOpenAI(params())).resolves.toMatchObject({ textContent: "complete", finishReason: "stop" })
  })

  it("maps incomplete terminal events to an explicit finish reason", async () => {
    mocks.create.mockResolvedValue((async function* () {
      yield { type: "response.output_text.delta", delta: "truncated" }
      yield { type: "response.completed", response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } } }
    })())

    await expect(streamOpenAI(params())).resolves.toMatchObject({ textContent: "truncated", finishReason: "length" })
  })
})

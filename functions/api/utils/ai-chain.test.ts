// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { runAiChain, NoAiServiceConfiguredError, AllProvidersFailedError, GROQ_BASE_URL, AI_CHAIN_MODELS } from "./ai-chain"

const { groqCreateMock, geminiGenerateMock, openaiCreateMock } = vi.hoisted(() => ({
  groqCreateMock: vi.fn(),
  geminiGenerateMock: vi.fn(),
  openaiCreateMock: vi.fn(),
}))

vi.mock("openai", () => ({
  default: vi.fn((opts: { baseURL?: string } = {}) => ({
    chat: {
      completions: {
        create: (params: unknown) => (opts.baseURL === GROQ_BASE_URL ? groqCreateMock(params) : openaiCreateMock(params)),
      },
    },
  })),
}))

vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn(() => ({
    models: {
      generateContent: geminiGenerateMock,
    },
  })),
}))

function mockLogger() {
  return { warn: vi.fn() }
}

function makeEnv(overrides: Record<string, string> = {}) {
  return { GROQ_API_KEY: "groq-key", GEMINI_API_KEY: "gemini-key", OPENAI_API_KEY: "openai-key", ...overrides }
}

const OPTS = {
  systemPrompt: "system",
  userContent: "user",
  maxTokens: 40,
}

describe("runAiChain", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "groq text" } }] })
    geminiGenerateMock.mockResolvedValue({ text: "gemini text" })
    openaiCreateMock.mockResolvedValue({ choices: [{ message: { content: "openai text" } }] })
  })

  it("tries providers in order groq -> gemini -> openai", async () => {
    const result = await runAiChain(makeEnv(), OPTS, mockLogger())
    expect(result).toEqual({ text: "groq text", provider: "groq" })
    expect(geminiGenerateMock).not.toHaveBeenCalled()
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })

  it("uses gemini when groq is unavailable", async () => {
    const result = await runAiChain(makeEnv({ GROQ_API_KEY: "" }), OPTS, mockLogger())
    expect(result).toEqual({ text: "gemini text", provider: "gemini" })
    expect(groqCreateMock).not.toHaveBeenCalled()
  })

  it("uses openai when groq and gemini are unavailable", async () => {
    const result = await runAiChain(makeEnv({ GROQ_API_KEY: "", GEMINI_API_KEY: "" }), OPTS, mockLogger())
    expect(result).toEqual({ text: "openai text", provider: "openai" })
  })

  it("falls back to the next provider when the current one throws", async () => {
    groqCreateMock.mockRejectedValue(new Error("groq down"))
    geminiGenerateMock.mockRejectedValue(new Error("gemini down"))
    const result = await runAiChain(makeEnv(), OPTS, mockLogger())
    expect(result).toEqual({ text: "openai text", provider: "openai" })
  })

  it("falls through when a provider returns empty text", async () => {
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "   " } }] })
    const result = await runAiChain(makeEnv(), OPTS, mockLogger())
    expect(result).toEqual({ text: "gemini text", provider: "gemini" })
  })

  it("falls through when the accept predicate rejects a response", async () => {
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "report" } }] })
    geminiGenerateMock.mockResolvedValue({ text: "also bad" })
    const accept = vi.fn((t: string) => t !== "report" && t !== "also bad")
    const result = await runAiChain(makeEnv(), { ...OPTS, accept }, mockLogger())
    expect(result).toEqual({ text: "openai text", provider: "openai" })
    expect(accept).toHaveBeenCalledWith("report")
    expect(accept).toHaveBeenCalledWith("also bad")
  })

  it("returns null when every provider completes but none is usable", async () => {
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "report" } }] })
    geminiGenerateMock.mockResolvedValue({ text: "report" })
    openaiCreateMock.mockResolvedValue({ choices: [{ message: { content: "" } }] })
    const result = await runAiChain(makeEnv(), { ...OPTS, accept: (t) => t === "good" }, mockLogger())
    expect(result).toBeNull()
  })

  it("throws AllProvidersFailedError when every provider errors", async () => {
    groqCreateMock.mockRejectedValue(new Error("groq down"))
    geminiGenerateMock.mockRejectedValue(new Error("gemini down"))
    openaiCreateMock.mockRejectedValue(new Error("openai down"))
    const logger = mockLogger()
    const promise = runAiChain(makeEnv(), OPTS, logger)
    await expect(promise).rejects.toBeInstanceOf(AllProvidersFailedError)
    await expect(promise).rejects.toMatchObject({ lastError: "openai down" })
    expect(logger.warn).toHaveBeenCalledTimes(3)
  })

  it("throws NoAiServiceConfiguredError when no provider keys are set", async () => {
    await expect(runAiChain({}, OPTS, mockLogger())).rejects.toBeInstanceOf(NoAiServiceConfiguredError)
  })

  it("treats whitespace-only provider keys as unconfigured", async () => {
    await expect(runAiChain({
      GROQ_API_KEY: "   ",
      GEMINI_API_KEY: "\t",
      OPENAI_API_KEY: "\n",
    }, OPTS, mockLogger())).rejects.toBeInstanceOf(NoAiServiceConfiguredError)
    expect(groqCreateMock).not.toHaveBeenCalled()
    expect(geminiGenerateMock).not.toHaveBeenCalled()
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })

  it("uses the first non-empty key from comma-separated key lists", async () => {
    const result = await runAiChain({
      GROQ_API_KEY: "",
      GEMINI_API_KEYS: " , , gemini-key-3,gemini-key-4",
    }, OPTS, mockLogger())
    expect(result).toEqual({ text: "gemini text", provider: "gemini" })
  })

  it("falls back from a blank single key to a populated key list", async () => {
    const result = await runAiChain({
      GROQ_API_KEY: "",
      GEMINI_API_KEY: "   ",
      GEMINI_API_KEYS: "gemini-list-key",
    }, OPTS, mockLogger())
    expect(result).toEqual({ text: "gemini text", provider: "gemini" })
  })

  it("uses the first key from comma-separated key lists", async () => {
    const env = { GEMINI_API_KEYS: "k1,k2", OPENAI_API_KEYS: "oa1,oa2", GROQ_API_KEY: "" }
    await runAiChain(env, OPTS, mockLogger())
    expect(geminiGenerateMock).toHaveBeenCalledWith(expect.objectContaining({
      model: AI_CHAIN_MODELS.gemini,
      contents: "user",
      config: expect.objectContaining({
        systemInstruction: "system",
        maxOutputTokens: 40,
        temperature: 0.3,
      }),
    }))
    expect(groqCreateMock).not.toHaveBeenCalled()
  })

  it("passes model, temperature and max_tokens to groq and openai", async () => {
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: "" } }] })
    geminiGenerateMock.mockResolvedValue({ text: "" })
    await runAiChain(makeEnv(), { ...OPTS, temperature: 0.7, maxTokens: 4000 }, mockLogger())
    const groqParams = groqCreateMock.mock.calls[0][0]
    expect(groqParams).toMatchObject({
      model: AI_CHAIN_MODELS.groq,
      temperature: 0.7,
      max_tokens: 4000,
      messages: [
        { role: "system", content: "system" },
        { role: "user", content: "user" },
      ],
    })
    const openaiParams = openaiCreateMock.mock.calls[0][0]
    expect(openaiParams).toMatchObject({ model: AI_CHAIN_MODELS.openai, temperature: 0.7, max_tokens: 4000 })
  })

  it("defaults temperature to 0.3", async () => {
    await runAiChain(makeEnv({ GROQ_API_KEY: "", GEMINI_API_KEY: "" }), OPTS, mockLogger())
    expect(openaiCreateMock).toHaveBeenCalledWith(expect.objectContaining({ temperature: 0.3 }))
  })

  it("does not attempt providers whose keys are absent", async () => {
    await runAiChain({ GROQ_API_KEY: "groq-key" }, OPTS, mockLogger())
    expect(geminiGenerateMock).not.toHaveBeenCalled()
    expect(openaiCreateMock).not.toHaveBeenCalled()
  })
})

// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequestPost, onRequestOptions } from "./download-check"

vi.mock("../utils/cors", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  corsHeaders: { "Access-Control-Allow-Origin": "*" },
}))

function makeContext(overrides: Record<string, unknown> = {}) {
  const agentSessions = {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
  } as unknown as KVNamespace
  const defaultEnv = { AGENT_SESSIONS: agentSessions }
  const mergedEnv = overrides.env
    ? { ...defaultEnv, ...(overrides.env as Record<string, unknown>) }
    : defaultEnv
  const { env: _env, ...restOverrides } = overrides
  return {
    request: new Request("https://example.com/api/exports/download-check", { method: "POST" }),
    env: mergedEnv,
    data: {},
    params: {},
    waitUntil: vi.fn(),
    ...restOverrides,
  } as any
}

describe("onRequestOptions", () => {
  it("returns 200 with CORS headers", async () => {
    const response = await onRequestOptions(makeContext())
    expect(response.status).toBe(200)
  })
})

describe("onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("allows download when under limit", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue(null)
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.allowed).toBe(true)
    expect(body.remaining).toBe(1)
  })

  it("blocks download when over limit", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue("2")
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.allowed).toBe(false)
    expect(body.remaining).toBe(0)
  })

  it("tracks count in KV and decrements remaining", async () => {
    const ctx = makeContext()
    ctx.env.AGENT_SESSIONS.get.mockResolvedValue("1")
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.allowed).toBe(true)
    expect(body.remaining).toBe(0)
    expect(ctx.env.AGENT_SESSIONS.put).toHaveBeenCalledWith(
      expect.stringContaining("download:"),
      "2",
    )
  })
})

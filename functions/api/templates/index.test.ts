// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSqliteD1 } from "../../test-support/sqlite-d1"
import { onRequestGet, onRequestPost, onRequestOptions } from "./index"

vi.mock("../utils/auth", () => ({ getSessionUser: vi.fn() }))
vi.mock("../utils/response", () => ({
  getCorsHeaders: vi.fn(() => ({ "Access-Control-Allow-Origin": "*" })),
  json: vi.fn((data: unknown, status = 200, headers?: Record<string, string>) => new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })),
}))
vi.mock("../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

const schemaFiles = [
  new URL("../../../schema.sql", import.meta.url),
  new URL("../../../migrations/048_unified_agent_cloud.sql", import.meta.url),
  new URL("../../../migrations/049_agent_template_history_guards.sql", import.meta.url),
]
const databases: ReturnType<typeof createSqliteD1>[] = []
const logger = () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() })

function makeDatabase() {
  const database = createSqliteD1(schemaFiles)
  databases.push(database)
  return database
}

function makeContext(
  request: Request,
  database = makeDatabase(),
  legacyTemplates: unknown = null,
) {
  const sessions = {
    get: vi.fn().mockResolvedValue(legacyTemplates),
    put: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
  }
  return {
    request,
    env: { DB: database.db, AGENT_SESSIONS: sessions },
    data: { logger: logger() },
    params: {},
    waitUntil: vi.fn(),
    database,
    sessions,
  } as any
}

function post(body: Record<string, unknown>) {
  return new Request("https://example.com/api/templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1", email: "t@t.com", name: "T", plan: "free" } } as any)
})

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
})

describe("personal templates endpoint", () => {
  it("returns CORS headers for preflight", async () => {
    const response = await onRequestOptions(makeContext(new Request("https://example.com/api/templates")))
    expect(response.status).toBe(200)
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    const response = await onRequestGet(makeContext(new Request("https://example.com/api/templates")))
    expect(response.status).toBe(429)
  })

  it("requires a signed-in account", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const response = await onRequestGet(makeContext(new Request("https://example.com/api/templates")))
    expect(response.status).toBe(401)
  })

  it("returns an empty list when no legacy templates exist", async () => {
    const response = await onRequestGet(makeContext(new Request("https://example.com/api/templates")))
    expect(response.status).toBe(200)
    expect((await response.json()).templates).toEqual([])
  })

  it("imports and returns validated legacy templates", async () => {
    const template = { id: "t1", name: "My Template", content: [] }
    const ctx = makeContext(new Request("https://example.com/api/templates"), makeDatabase(), [template])
    const response = await onRequestGet(ctx)
    expect(response.status).toBe(200)
    expect((await response.json()).templates).toMatchObject([template])
    expect(ctx.sessions.get).toHaveBeenCalledWith("templates:u1", "json")
    expect(ctx.database.sql.prepare("SELECT id FROM personal_templates WHERE user_id = 'u1'").all()).toHaveLength(1)
  })

  it("returns a server error when the legacy store is unavailable", async () => {
    const ctx = makeContext(new Request("https://example.com/api/templates"))
    ctx.sessions.get.mockRejectedValue(new Error("KV unavailable"))
    expect((await onRequestGet(ctx)).status).toBe(500)
  })

  it("validates the complete native template payload", async () => {
    const response = await onRequestPost(makeContext(post({ name: "T" })))
    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("valid template id, name, and Plate content")
  })

  it("returns 429 when personal template writes are rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    expect((await onRequestPost(makeContext(post({ id: "t1", name: "T", content: [] })))).status).toBe(429)
  })

  it("requires authentication before saving", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    expect((await onRequestPost(makeContext(post({ id: "t1", name: "T", content: [] })))).status).toBe(401)
  })

  it("creates a D1-backed personal template and emits its change event", async () => {
    const ctx = makeContext(post({ id: "t1", name: "New Template", content: [] }))
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect((await response.json()).template).toMatchObject({ id: "t1", name: "New Template", category: "custom" })
    expect(ctx.database.sql.prepare("SELECT id FROM personal_templates WHERE user_id = 'u1'").all()).toHaveLength(1)
    expect(ctx.database.sql.prepare("SELECT event_type FROM draft_change_events WHERE user_id = 'u1'").get()).toMatchObject({ event_type: "template.saved" })
  })

  it("updates an imported template without creating a second row", async () => {
    const ctx = makeContext(post({
      id: "t1",
      name: "Updated Name",
      content: [{ id: "p1", type: "p", children: [{ text: "Updated" }] }],
    }), makeDatabase(), [{ id: "t1", name: "Old Name", content: [] }])
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect((await response.json()).template.name).toBe("Updated Name")
    expect(ctx.database.sql.prepare("SELECT COUNT(*) AS count FROM personal_templates WHERE user_id = 'u1'").get()).toMatchObject({ count: 1 })
  })

  it("returns a server error when legacy migration storage fails", async () => {
    const ctx = makeContext(post({ id: "t1", name: "T", content: [] }))
    ctx.sessions.get.mockRejectedValue(new Error("KV unavailable"))
    expect((await onRequestPost(ctx)).status).toBe(500)
  })

  it("enforces the per-user template cap in D1", async () => {
    const ctx = makeContext(post({ id: "overflow", name: "Overflow", content: [] }))
    for (let index = 0; index < 100; index++) {
      const id = `t${index}`
      ctx.database.sql.prepare("INSERT INTO personal_templates (user_id, id, data_json, updated_at) VALUES (?, ?, ?, ?)")
        .run("u1", id, JSON.stringify({ id, name: id, content: [] }), index)
    }
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("100")
    expect(ctx.database.sql.prepare("SELECT COUNT(*) AS count FROM personal_templates WHERE user_id = 'u1'").get()).toMatchObject({ count: 100 })
  })

  it("rejects a template over the storage size cap", async () => {
    const request = post({ id: "large", name: "Large", content: [{ id: "p1", type: "p", children: [{ text: "x".repeat(1_050_000) }] }] })
    expect((await onRequestPost(makeContext(request))).status).toBe(400)
  })
})

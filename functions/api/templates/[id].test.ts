// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSqliteD1 } from "../../test-support/sqlite-d1"
import { onRequestDelete, onRequestOptions } from "./[id]"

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

function makeContext(legacyTemplates: unknown = null, id: string | null = "t1") {
  const database = createSqliteD1(schemaFiles)
  databases.push(database)
  const sessions = {
    get: vi.fn().mockResolvedValue(legacyTemplates),
    put: vi.fn(),
    delete: vi.fn(),
    list: vi.fn(),
  }
  return {
    request: new Request("https://example.com/api/templates/t1"),
    env: { DB: database.db, AGENT_SESSIONS: sessions },
    data: { logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } },
    params: id === null ? {} : { id },
    waitUntil: vi.fn(),
    database,
    sessions,
  } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "u1", email: "t@t.com", name: "T", plan: "free" } } as any)
})

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
})

describe("personal template deletion", () => {
  it("returns preflight headers", async () => {
    const response = await onRequestOptions(makeContext())
    expect(response.status).toBe(200)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it("returns 429 when rate limited", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 10 })
    expect((await onRequestDelete(makeContext())).status).toBe(429)
  })

  it("requires authentication", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    expect((await onRequestDelete(makeContext())).status).toBe(401)
  })

  it("rejects a missing template id", async () => {
    expect((await onRequestDelete(makeContext(null, null))).status).toBe(400)
  })

  it("returns 404 for a template outside the migrated account collection", async () => {
    const ctx = makeContext([{ id: "other", name: "Other", content: [] }])
    expect((await onRequestDelete(ctx)).status).toBe(404)
    expect(ctx.database.sql.prepare("SELECT COUNT(*) AS count FROM personal_templates WHERE user_id = 'u1'").get()).toMatchObject({ count: 1 })
  })

  it("deletes only the requested template and records the change", async () => {
    const ctx = makeContext([
      { id: "t1", name: "To Delete", content: [] },
      { id: "t2", name: "Keep", content: [] },
    ])
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true })
    expect(ctx.database.sql.prepare("SELECT id FROM personal_templates WHERE user_id = 'u1'").all()).toMatchObject([{ id: "t2" }])
    expect(ctx.database.sql.prepare("SELECT event_type FROM draft_change_events WHERE user_id = 'u1'").get()).toMatchObject({ event_type: "template.deleted" })
  })

  it("returns 500 when the legacy migration store is unavailable", async () => {
    const ctx = makeContext()
    ctx.sessions.get.mockRejectedValue(new Error("KV unavailable"))
    expect((await onRequestDelete(ctx)).status).toBe(500)
  })
})

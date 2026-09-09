// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestPatch } from "./metadata"

vi.mock("../utils/auth", () => ({ getSessionUser: vi.fn() }))
vi.mock("../utils/rate-limit", () => ({ isRateLimitedWithBinding: vi.fn() }))

import * as auth from "../utils/auth"
import * as rateLimit from "../utils/rate-limit"

function makeDb(rows: unknown[] = []) {
  const all = vi.fn().mockResolvedValue({ results: rows })
  const run = vi.fn().mockResolvedValue({ meta: { changes: rows.length } })
  const bind = vi.fn(() => ({ all, run, first: vi.fn() }))
  return {
    prepare: vi.fn(() => ({ bind })),
    all,
    run,
    bind,
  } as unknown as D1Database
}

function makeContext(db: D1Database, request: Request) {
  return {
    request,
    env: { DB: db },
    data: { logger: { error: vi.fn() } },
  } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(auth.getSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
  vi.mocked(rateLimit.isRateLimitedWithBinding).mockResolvedValue({ limited: false, retryAfter: null })
})

describe("draft metadata endpoint", () => {
  it("updates only requested metadata and returns canonical state", async () => {
    const db = makeDb([
      { id: "draft-1", starred_at: null, trashed_at: null },
      { id: "draft-2", starred_at: 100, trashed_at: null },
    ])
    const request = new Request("https://example.com/api/drafts/metadata", {
      method: "PATCH",
      headers: { Origin: "https://app.underleaf.xyz", Cookie: "__session=session" },
      body: JSON.stringify({ ids: ["draft-1", "draft-1", "draft-2"], starred: true }),
    })
    const response = await onRequestPatch(makeContext(db, request))
    expect(response.status).toBe(200)
    expect((await response.json()).updated).toBe(2)
    expect(db.prepare).toHaveBeenCalledTimes(3)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.underleaf.xyz")
  })

  it("rejects malformed partial updates", async () => {
    const db = makeDb()
    const request = new Request("https://example.com/api/drafts/metadata", {
      method: "PATCH",
      body: JSON.stringify({ ids: ["draft-1"], trashed: "yes" }),
    })
    const response = await onRequestPatch(makeContext(db, request))
    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("must be booleans")
  })
})

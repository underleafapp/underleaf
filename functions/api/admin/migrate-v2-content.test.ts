// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestPost } from "./migrate-v2-content"

vi.mock("../utils/auth", () => ({ getContextSessionUser: vi.fn(), isAdminUser: vi.fn() }))

import { getContextSessionUser, isAdminUser } from "../utils/auth"

const document = {
  version: 2, schemaRevision: 1, id: "draft-1", title: "Legacy alias",
  content: [{ id: "node-1", type: "paragraph", children: [{ text: "Hello" }] }],
  variables: [], publishing: {}, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
}

describe("admin V2 content migration", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getContextSessionUser).mockResolvedValue({ user: { id: "admin", email: "admin@example.test" } } as any)
    vi.mocked(isAdminUser).mockReturnValue(true)
  })

  it("deletes a generated target object when its D1 compare-and-swap loses", async () => {
    const first = vi.fn()
      .mockResolvedValueOnce(null)
    const db = {
      batch: vi.fn(async () => [{ results: [] }, { results: [] }]),
      prepare: vi.fn((sql: string) => ({
        bind: vi.fn(() => sql.startsWith("SELECT id, user_id")
          ? { all: vi.fn().mockResolvedValue({ results: [{ id: "draft-1", user_id: "u1", version: 7, object_key: "drafts/u1/draft-1/versions/live.json" }] }) }
          : { first }),
      })),
    } as unknown as D1Database
    const bucket = {
      get: vi.fn().mockResolvedValue({ json: vi.fn().mockResolvedValue(document) }),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    } as unknown as R2Bucket
    const response = await onRequestPost({
      request: new Request("https://example.test/api/admin/migrate-v2-content", { method: "POST", body: "{}" }),
      env: { DB: db, DATA_BUCKET: bucket }, data: {}, params: {},
    } as any)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ conflicted: 1, migrated: 0 })
    expect(bucket.delete).toHaveBeenCalledWith(expect.stringMatching(/^drafts\/u1\/draft-1\/versions\/schema2-7-.+\.json$/))
  })
})

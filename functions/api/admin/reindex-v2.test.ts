// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestPost } from "./reindex-v2"

vi.mock("../utils/auth", () => ({ getContextSessionUser: vi.fn(), isAdminUser: vi.fn() }))

import { getContextSessionUser, isAdminUser } from "../utils/auth"

describe("admin V2 reindex", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getContextSessionUser).mockResolvedValue({ user: { id: "admin", email: "admin@example.test" } } as any)
    vi.mocked(isAdminUser).mockReturnValue(true)
  })

  it("never indexes a pre-schema migration recovery snapshot as live content", async () => {
    const bucket = {
      list: vi.fn().mockResolvedValue({
        objects: [{ key: "drafts/u1/draft-1/versions/pre-schema2-7.json", uploaded: new Date() }],
        truncated: false,
      }),
      get: vi.fn(),
    } as unknown as R2Bucket
    const db = { prepare: vi.fn() } as unknown as D1Database
    const response = await onRequestPost({
      request: new Request("https://example.test/api/admin/reindex-v2", { method: "POST", body: "{}" }),
      env: { DB: db, DATA_BUCKET: bucket }, data: {}, params: {},
    } as any)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ indexed: 0, skipped: 0 })
    expect(bucket.get).not.toHaveBeenCalled()
    expect(db.prepare).not.toHaveBeenCalled()
  })

  it("drops an oversized opaque R2 cursor before listing", async () => {
    const bucket = {
      list: vi.fn().mockResolvedValue({ objects: [], truncated: false }),
      get: vi.fn(),
    } as unknown as R2Bucket
    const response = await onRequestPost({
      request: new Request("https://example.test/api/admin/reindex-v2", { method: "POST", body: JSON.stringify({ cursor: "x".repeat(2049) }) }),
      env: { DB: { prepare: vi.fn() } as unknown as D1Database, DATA_BUCKET: bucket }, data: {}, params: {},
    } as any)
    expect(response.status).toBe(200)
    expect(bucket.list).toHaveBeenCalledWith(expect.objectContaining({ cursor: undefined }))
  })
})

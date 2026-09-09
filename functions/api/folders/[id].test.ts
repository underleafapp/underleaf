// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { onRequestDelete } from "./[id]"

vi.mock("../utils/auth", () => ({ getSessionUser: vi.fn() }))
vi.mock("../utils/rate-limit", () => ({ isRateLimited: vi.fn() }))

import { getSessionUser } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"

function context(action: string) {
  const batch = vi.fn().mockResolvedValue([])
  const db = {
    prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first: vi.fn().mockResolvedValue({ id: "folder-1", parent_id: null }) })) })),
    batch,
  } as unknown as D1Database
  return {
    request: new Request(`https://example.test/api/folders/folder-1?action=${action}`, { method: "DELETE" }),
    env: { DB: db }, params: { id: "folder-1" }, data: { logger: { error: vi.fn() } }, waitUntil: vi.fn(), _batch: batch,
  } as any
}

describe("DELETE /api/folders/:id", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionUser).mockResolvedValue({ user: { id: "user-1" } } as any)
    vi.mocked(isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  it("rejects an unknown action instead of silently moving documents to root", async () => {
    const ctx = context("typo")
    const response = await onRequestDelete(ctx)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Invalid folder deletion action" })
    expect(ctx._batch).not.toHaveBeenCalled()
  })
})

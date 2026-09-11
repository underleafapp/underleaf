import { describe, expect, it, vi } from "vitest"
import { WebhookDeliveryRepository } from "./webhook-delivery"

function dbFor({ insertChanges = 1, existing = null, takeoverChanges = 0 } = {}) {
  const run = vi.fn()
    .mockResolvedValueOnce({ meta: { changes: insertChanges } })
    .mockResolvedValueOnce({ meta: { changes: takeoverChanges } })
  const first = vi.fn().mockResolvedValue(existing)
  const bind = vi.fn().mockReturnValue({ run, first })
  const db = { prepare: vi.fn().mockReturnValue({ bind }) } as unknown as D1Database
  return { db, run, first }
}

describe("WebhookDeliveryRepository", () => {
  it("claims a new delivery without a second lookup", async () => {
    const { db, first } = dbFor()
    await expect(new WebhookDeliveryRepository(db).claim("wh_1", 100)).resolves.toEqual({ kind: "claimed" })
    expect(first).not.toHaveBeenCalled()
  })

  it("distinguishes processed, in-flight, and stale claims", async () => {
    await expect(new WebhookDeliveryRepository(dbFor({ insertChanges: 0, existing: { status: "processed", updated_at: 90 } }).db).claim("wh_1", 100)).resolves.toEqual({ kind: "processed" })
    await expect(new WebhookDeliveryRepository(dbFor({ insertChanges: 0, existing: { status: "processing", updated_at: 99 }, takeoverChanges: 0 }).db).claim("wh_1", 100)).resolves.toEqual({ kind: "in_flight" })
    await expect(new WebhookDeliveryRepository(dbFor({ insertChanges: 0, existing: { status: "processing", updated_at: 0 }, takeoverChanges: 1 }).db).claim("wh_1", 100)).resolves.toEqual({ kind: "claimed" })
  })

  it("returns retry when the claim transaction cannot be completed", async () => {
    const run = vi.fn().mockRejectedValue(new Error("D1 down"))
    const db = { prepare: vi.fn().mockReturnValue({ bind: vi.fn().mockReturnValue({ run }) }) } as unknown as D1Database
    const result = await new WebhookDeliveryRepository(db).claim("wh_1", 100)
    expect(result.kind).toBe("retry")
  })

  it("keeps failure and completion writes explicit", async () => {
    const { db, run } = dbFor()
    const repo = new WebhookDeliveryRepository(db)
    await repo.markFailed("wh_1", 100)
    await repo.markProcessed("wh_1", 200)
    expect(run).toHaveBeenCalledTimes(2)
    expect(db.prepare).toHaveBeenNthCalledWith(1, expect.stringContaining("status = 'failed'"))
    expect(db.prepare).toHaveBeenNthCalledWith(2, expect.stringContaining("status = 'processed'"))
  })
})

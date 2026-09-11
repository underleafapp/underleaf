export type WebhookClaimResult =
  | { kind: "claimed" }
  | { kind: "processed" }
  | { kind: "in_flight" }
  | { kind: "retry"; error: unknown }

/** Owns delivery idempotency state; lifecycle handlers never manipulate it. */
export class WebhookDeliveryRepository {
  constructor(private readonly db: D1Database) {}

  async claim(key: string, now = Date.now()): Promise<WebhookClaimResult> {
    try {
      const result = await this.db.prepare(
        "INSERT OR IGNORE INTO idempotency_keys (key, created_at, status, updated_at) VALUES (?, ?, 'processing', ?)",
      ).bind(key, now, now).run()
      if ((result.meta.changes ?? 0) > 0) return { kind: "claimed" }

      const existing = await this.db.prepare(
        "SELECT status, updated_at FROM idempotency_keys WHERE key = ?",
      ).bind(key).first<{ status: string; updated_at: number | null }>()
      if (!existing) return { kind: "retry", error: new Error("Idempotency claim disappeared") }
      if (existing.status === "processed") return { kind: "processed" }

      const staleBefore = now - 10 * 60 * 1000
      const takeover = await this.db.prepare(
        "UPDATE idempotency_keys SET status = 'processing', updated_at = ? WHERE key = ? AND status IN ('failed', 'processing') AND (status = 'failed' OR updated_at IS NULL OR updated_at < ?)",
      ).bind(now, key, staleBefore).run()
      return (takeover.meta.changes ?? 0) > 0 ? { kind: "claimed" } : { kind: "in_flight" }
    } catch (error) {
      return { kind: "retry", error }
    }
  }

  markFailed(key: string, now = Date.now()): Promise<D1Result> {
    return this.db.prepare(
      "UPDATE idempotency_keys SET status = 'failed', updated_at = ? WHERE key = ? AND status = 'processing'",
    ).bind(now, key).run()
  }

  markProcessed(key: string, now = Date.now()): Promise<D1Result> {
    return this.db.prepare(
      "UPDATE idempotency_keys SET status = 'processed', updated_at = ? WHERE key = ? AND status = 'processing'",
    ).bind(now, key).run()
  }
}

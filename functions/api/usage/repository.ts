import { allD1 } from "../utils/d1"
import type { UsageHistoryRow } from "./read-model"

function parseUsageRow(value: unknown): UsageHistoryRow | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.date !== "string" || typeof row.tier !== "string" || typeof row.used_tokens !== "number") return null
  if (!Number.isFinite(row.used_tokens)) return null
  return { date: row.date, tier: row.tier, used_tokens: row.used_tokens }
}

/** Token-budget read model. SQL and row coercion stay inside the data adapter. */
export async function listTokenUsage(db: D1Database, since: string): Promise<UsageHistoryRow[]> {
  return allD1(db.prepare("SELECT date, tier, used_tokens FROM token_budget WHERE date >= ? ORDER BY date").bind(since), parseUsageRow)
}

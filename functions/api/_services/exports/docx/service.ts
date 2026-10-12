export interface DocxPermitResult {
  allowed: boolean
  remaining: number
}

const OPERATION_ID_PATTERN = /^[A-Za-z0-9._~-]{16,128}$/
const REQUEST_HASH_PATTERN = /^[a-f0-9]{64}$/

export class DocxOperationIdReusedError extends Error {
  constructor() {
    super("The DOCX operation ID is already bound to a different export request.")
    this.name = "DocxOperationIdReusedError"
  }
}

export function docxExportLimit(plan: string): number {
  if (plan === "premium") return 200
  if (plan === "free") return 50
  return 0
}

export function currentIsoWeek(date = new Date()): string {
  const value = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = value.getUTCDay() || 7
  value.setUTCDate(value.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(value.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((value.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${value.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}

/** Reserve one quota unit for the existing browser export flow. */
export async function reserveDocxExport(
  database: D1Database,
  userId: string,
  plan: string,
  now = Date.now(),
): Promise<DocxPermitResult> {
  const limit = docxExportLimit(plan)
  if (limit === 0) return { allowed: false, remaining: 0 }
  const week = currentIsoWeek(new Date(now))
  const reservation = await database.prepare(
    `INSERT INTO docx_exports (user_id, week, count, updated_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(user_id, week) DO UPDATE SET
       count = count + 1,
       updated_at = ?
     WHERE count < ?`,
  ).bind(userId, week, now, now, limit).run()

  if ((reservation.meta?.changes ?? 0) === 0) return { allowed: false, remaining: 0 }
  const row = await database.prepare("SELECT count FROM docx_exports WHERE user_id = ? AND week = ?")
    .bind(userId, week).first<{ count: number }>()
  const count = row?.count
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1 || count > limit) {
    throw new Error("The DOCX quota counter is invalid")
  }
  return { allowed: true, remaining: limit - count }
}

/**
 * Idempotently reserve a DOCX slot for a desktop or CLI render. D1 serializes
 * each batch transaction; the reservation row gates the quota increment, and
 * the operation ID written with the increment distinguishes a successful
 * reservation from a quota-exhausted attempt.
 */
export async function reserveDocxExportForOperation(
  database: D1Database,
  userId: string,
  plan: string,
  operationId: string,
  requestHash: string,
  now = Date.now(),
): Promise<DocxPermitResult> {
  if (!OPERATION_ID_PATTERN.test(operationId)) throw new Error("Invalid DOCX operation identity")
  if (!REQUEST_HASH_PATTERN.test(requestHash)) throw new Error("Invalid DOCX request fingerprint")
  const limit = docxExportLimit(plan)
  const week = currentIsoWeek(new Date(now))
  await database.batch([
    database.prepare(
      `INSERT OR IGNORE INTO docx_export_reservations
         (user_id, operation_id, request_hash, week, state, remaining, created_at)
       VALUES (?, ?, ?, ?, 'pending', 0, ?)`,
    ).bind(userId, operationId, requestHash, week, now),
    database.prepare(
      `INSERT INTO docx_exports (user_id, week, count, updated_at, last_operation_id)
       SELECT ?, ?, 1, ?, ?
       WHERE ? > 0 AND EXISTS (
         SELECT 1 FROM docx_export_reservations
         WHERE user_id = ? AND operation_id = ? AND state = 'pending'
       )
       ON CONFLICT(user_id, week) DO UPDATE SET
         count = count + 1,
         updated_at = excluded.updated_at,
         last_operation_id = excluded.last_operation_id
       WHERE count < ?`,
    ).bind(userId, week, now, operationId, limit, userId, operationId, limit),
    database.prepare(
      `UPDATE docx_export_reservations
       SET state = 'allowed', remaining = ? - (
         SELECT count FROM docx_exports WHERE user_id = ? AND week = ?
       )
       WHERE user_id = ? AND operation_id = ? AND state = 'pending'
         AND EXISTS (
           SELECT 1 FROM docx_exports
           WHERE user_id = ? AND week = ? AND last_operation_id = ?
         )`,
    ).bind(limit, userId, week, userId, operationId, userId, week, operationId),
    database.prepare(
      `UPDATE docx_export_reservations SET state = 'denied', remaining = 0
       WHERE user_id = ? AND operation_id = ? AND state = 'pending'`,
    ).bind(userId, operationId),
  ])

  const result = await database.prepare(
    "SELECT request_hash, state, remaining FROM docx_export_reservations WHERE user_id = ? AND operation_id = ?",
  ).bind(userId, operationId).first<{ request_hash: string; state: "pending" | "allowed" | "denied"; remaining: number }>()
  if (!result || !REQUEST_HASH_PATTERN.test(result.request_hash)) {
    throw new Error("The DOCX permit could not be recovered")
  }
  if (result.request_hash !== requestHash) throw new DocxOperationIdReusedError()
  if ((result.state !== "allowed" && result.state !== "denied")
    || !Number.isSafeInteger(result.remaining) || result.remaining < 0) {
    throw new Error("The DOCX permit could not be recovered")
  }
  return { allowed: result.state === "allowed", remaining: result.remaining }
}

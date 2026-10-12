import { digest } from "@underleaf/document-core/digest"

export interface MutationReceiptRow {
  request_hash: string
  result_json: string
}

export type ReceiptLookup =
  | { kind: "missing" }
  | { kind: "replay"; result: Record<string, unknown> }
  | { kind: "reused" }

export function validOperationId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
}

export async function mutationRequestHash(value: unknown): Promise<string> {
  return digest(value)
}

export async function findMutationReceipt(
  db: D1Database,
  userId: string,
  resourceId: string,
  operationId: string,
  requestHash: string,
): Promise<ReceiptLookup> {
  const receipt = await db.prepare(`SELECT request_hash, result_json FROM document_lifecycle_receipts
    WHERE user_id = ? AND resource_id = ? AND operation_id = ?`)
    .bind(userId, resourceId, operationId).first<MutationReceiptRow>()
  if (!receipt) return { kind: "missing" }
  if (receipt.request_hash !== requestHash) return { kind: "reused" }

  let result: unknown
  try {
    result = JSON.parse(receipt.result_json)
  } catch {
    throw new Error("Stored mutation receipt is not valid JSON")
  }
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error("Stored mutation receipt has an invalid result")
  }
  return { kind: "replay", result: result as Record<string, unknown> }
}

/** Insert a receipt only when the immediately preceding guarded write changed a row. */
export function mutationReceiptStatement(
  db: D1Database,
  receipt: {
    userId: string
    resourceId: string
    operationId: string
    requestHash: string
    resultJson: string
    createdAt: number
  },
): D1PreparedStatement {
  return db.prepare(`INSERT OR IGNORE INTO document_lifecycle_receipts
      (user_id, resource_id, operation_id, request_hash, result_json, created_at)
    SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0`)
    .bind(receipt.userId, receipt.resourceId, receipt.operationId, receipt.requestHash, receipt.resultJson, receipt.createdAt)
}

export function replayedResult(result: Record<string, unknown>): Record<string, unknown> {
  return { ...result, replayed: true }
}

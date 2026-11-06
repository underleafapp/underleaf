import type { ApiEnv } from "../types/environment"
import type { AgentActor } from "../auth/agent-service"
import { changeEventStatement } from "./change-feed"

export async function hasDraftTombstone(env: ApiEnv, draftId: string): Promise<boolean> {
  return Boolean(await env.DB.prepare("SELECT id FROM draft_tombstones WHERE id = ?").bind(draftId).first())
}

/** Pointer, retry receipt, and recovery evidence are one D1 transaction. */
export function commitDraftSave(env: ApiEnv, commit: D1PreparedStatement, input: {
  userId: string
  draftId: string
  mutationId: string
  hash: string
  now: number
  objectKey: string
  serverVersion: number
  actor?: AgentActor
  /** One line for version history, such as "Added 2 blocks" or "Restored version 12". */
  summary?: string
  operationReceipt?: { requestHash: string; resultJson: string }
  lifecycleReceipt?: { resourceId: string; requestHash: string; resultJson: string }
}) {
  const { userId, draftId, mutationId, hash, now, objectKey, serverVersion } = input
  const actor = input.actor ?? { type: "user" as const, userId }
  const statements: D1PreparedStatement[] = [
    commit,
    env.DB.prepare(`INSERT OR IGNORE INTO draft_save_receipts
      (user_id, draft_id, mutation_id, request_hash, version, created_at)
      SELECT ?, ?, ?, ?, version, ? FROM drafts WHERE id = ? AND user_id = ? AND object_key = ?`)
      .bind(userId, draftId, mutationId, hash, now, draftId, userId, objectKey),
    env.DB.prepare(`INSERT OR IGNORE INTO draft_commits
      (object_key, draft_id, user_id, version, committed_at, actor_type, actor_name, actor_grant_id, summary)
      SELECT object_key, id, user_id, version, ?, ?, ?, ?, ? FROM drafts WHERE id = ? AND user_id = ? AND object_key = ?`)
      .bind(now, actor.type, actor.name ?? null, actor.grantId ?? null, input.summary?.slice(0, 200) ?? null, draftId, userId, objectKey),
    changeEventStatement(env.DB, {
      userId,
      draftId,
      serverVersion,
      type: "document.saved",
      occurredAt: now,
      actor,
      payload: {
        mutationId,
        ...(input.operationReceipt || input.lifecycleReceipt ? { operationId: mutationId } : {}),
      },
      onlyIfPreviousStatementChanged: Boolean(input.lifecycleReceipt),
      onlyIfDraftPointer: { objectKey, serverVersion },
    }),
  ]
  if (input.operationReceipt) {
    statements.push(env.DB.prepare(
      `INSERT OR IGNORE INTO document_operation_receipts
         (user_id, draft_id, operation_id, request_hash, result_json, created_at)
       SELECT ?, ?, ?, ?, ?, ? FROM drafts
       WHERE id = ? AND user_id = ? AND object_key = ? AND version = ?`,
    ).bind(
      userId,
      draftId,
      mutationId,
      input.operationReceipt.requestHash,
      input.operationReceipt.resultJson,
      now,
      draftId,
      userId,
      objectKey,
      serverVersion,
    ))
  }
  if (input.lifecycleReceipt) {
    statements.push(env.DB.prepare(
      `INSERT OR IGNORE INTO document_lifecycle_receipts
         (user_id, resource_id, operation_id, request_hash, result_json, created_at)
       SELECT ?, ?, ?, ?, ?, ? FROM drafts
       WHERE id = ? AND user_id = ? AND object_key = ? AND version = ?`,
    ).bind(
      userId,
      input.lifecycleReceipt.resourceId,
      mutationId,
      input.lifecycleReceipt.requestHash,
      input.lifecycleReceipt.resultJson,
      now,
      draftId,
      userId,
      objectKey,
      serverVersion,
    ))
  }
  return env.DB.batch<{ version: number }>(statements)
}

export async function isReferencedDraftObject(db: D1Database, draftId: string, objectKey: string): Promise<boolean> {
  // A lost acknowledgement can be followed by another save. Preserve the
  // earlier committed object even when it is no longer the current pointer.
  return Boolean(await db.prepare(`SELECT id FROM drafts WHERE id = ? AND object_key = ?
    UNION SELECT draft_id AS id FROM draft_commits WHERE draft_id = ? AND object_key = ? LIMIT 1`)
    .bind(draftId, objectKey, draftId, objectKey).first())
}

export function isRecoverableDraftObject(env: ApiEnv, draftId: string, objectKey: string) {
  return isReferencedDraftObject(env.DB, draftId, objectKey)
}

export function getCommittedDraftVersion(env: ApiEnv, userId: string, draftId: string) {
  return env.DB.prepare(`SELECT object_key, version FROM draft_commits WHERE user_id = ? AND draft_id = ?
    AND NOT EXISTS (SELECT 1 FROM draft_tombstones WHERE id = ?)
    ORDER BY version DESC, committed_at DESC LIMIT 1`)
    .bind(userId, draftId, draftId).first<{ object_key: string; version: number }>()
}

export function commitRecoveredDraft(env: ApiEnv, input: {
  draftId: string; userId: string; title: string; updatedAt: number; createdAt: number;
  version: number; nodeCount: number; target: string
}) {
  const { draftId, userId, title, updatedAt, createdAt, version, nodeCount, target } = input
  return env.DB.batch([
    env.DB.prepare(`INSERT INTO drafts (id, user_id, title, updated_at, created_at, version, node_count, document_version, object_key)
      SELECT ?, ?, ?, ?, ?, ?, ?, 2, ? WHERE NOT EXISTS (SELECT 1 FROM draft_tombstones WHERE id = ?)
      ON CONFLICT (id) DO NOTHING RETURNING id`)
      .bind(draftId, userId, title, updatedAt, createdAt, version, nodeCount, target, draftId),
    env.DB.prepare(`INSERT OR IGNORE INTO draft_commits (object_key, draft_id, user_id, version, committed_at)
      SELECT object_key, id, user_id, version, ? FROM drafts WHERE id = ? AND object_key = ?`)
      .bind(Date.now(), draftId, target),
  ])
}

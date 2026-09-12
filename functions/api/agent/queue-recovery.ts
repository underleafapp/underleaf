/** Restore a promoted submission when turn startup failed before a worker ran. */
export async function restorePromotedQueuedSubmission(
  db: D1Database,
  userId: string,
  sessionId: string,
  submissionId: string,
  turnId: string,
): Promise<boolean> {
  const posRow = await db.prepare(
    `SELECT COALESCE(MAX(position), -1) + 1 AS next_pos
     FROM chat_queued_submissions_v3
     WHERE user_id = ? AND session_id = ? AND status = 'pending'`,
  ).bind(userId, sessionId).first<{ next_pos?: number }>()
  const nextPos = Number(posRow?.next_pos ?? 0)

  const results = await db.batch([
    db.prepare(
      `UPDATE chat_queued_submissions_v3
       SET status = 'pending', promoted_turn_id = NULL, position = ?, updated_at = unixepoch()
       WHERE user_id = ? AND session_id = ? AND id = ?
         AND status = 'promoted' AND promoted_turn_id = ?`,
    ).bind(nextPos, userId, sessionId, submissionId, turnId),
    db.prepare(
      `UPDATE chat_sessions_v3
       SET queue_revision = queue_revision + 1, updated_at = unixepoch()
       WHERE user_id = ? AND id = ?
         AND EXISTS (
           SELECT 1 FROM chat_queued_submissions_v3
           WHERE user_id = ? AND session_id = ? AND id = ? AND status = 'pending'
         )`,
    ).bind(userId, sessionId, userId, sessionId, submissionId),
  ])
  const changes = (results[0] as { meta?: { changes?: number } } | undefined)?.meta?.changes
  return (changes ?? 0) === 1
}

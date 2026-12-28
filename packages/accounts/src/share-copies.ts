import { ApiError } from "./http"
import type { D1PreparedStatement, Env } from "./platform"

/** Each publish uses a fresh key. A cached KV value can never stand in for a newer revision. */
export async function publishCopy(env: Env, payload: string, link: (key: string) => D1PreparedStatement): Promise<boolean> {
  const key = crypto.randomUUID()
  // Record the upload before writing KV. The link's D1 trigger cancels cleanup
  // on commit, even if the Worker loses the database response.
  await env.DB.prepare("INSERT INTO share_cleanup (copy_key, delete_after) VALUES (?, unixepoch() + 3600)").bind(key).run()
  try {
    await env.SHARE_COPIES.put(key, payload)
  } catch {
    throw new ApiError(503, "storage_unavailable", "Shared document storage is unavailable or full. Try again later.")
  }
  const result = await link(key).run()
  if (result.meta.changes) return true
  // The link was revoked or another upload claimed the last slot.
  await env.DB.prepare("UPDATE share_cleanup SET delete_after = 0 WHERE copy_key = ?").bind(key).run()
  await cleanShareCopies(env)
  return false
}

/** Revoke access in D1 first. A failed KV delete stays queued for the scheduled retry. */
export async function cleanShareCopies(env: Env, limit = 4): Promise<void> {
  try {
    const { results } = await env.DB.prepare("SELECT copy_key FROM share_cleanup WHERE delete_after <= unixepoch() ORDER BY delete_after LIMIT ?")
      .bind(limit).all<{ copy_key: string }>()
    for (const { copy_key } of results) {
      await env.SHARE_COPIES.delete(copy_key)
      await env.DB.prepare("DELETE FROM share_cleanup WHERE copy_key = ?").bind(copy_key).run()
    }
  } catch {
    console.warn("[shares] Copy cleanup deferred until the next retry.")
  }
}

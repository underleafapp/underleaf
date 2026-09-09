import { getContextSessionUser, isAdminUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"

interface Env {
  DB: D1Database
  DATA_BUCKET: R2Bucket
  ADMIN_EMAILS?: string
  ADMIN_USER_IDS?: string
}

/** Operator endpoint suitable for a scheduled caller: removes orphaned
 * immutable versions for one V2 draft, retaining the committed pointer. */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const cors = getCorsHeaders(context.request.headers.get("Origin"))
  const session = await getContextSessionUser(context).catch(() => null)
  if (!session || !isAdminUser(session.user, context.env)) return json({ error: "Not found" }, 404, cors)
  const body = await context.request.json().catch(() => ({})) as { draftId?: unknown }
  if (typeof body.draftId !== "string" || !body.draftId) return json({ error: "draftId is required" }, 400, cors)

  const draft = await context.env.DB.prepare(
    "SELECT user_id, object_key FROM drafts WHERE id = ? AND document_version = 2",
  ).bind(body.draftId).first<{ user_id: string; object_key: string | null }>()
  if (!draft) return json({ error: "Draft not found" }, 404, cors)

  const prefix = `drafts/${draft.user_id}/${body.draftId}/versions/`
  let cursor: string | undefined
  let deleted = 0
  do {
    const page = await context.env.DATA_BUCKET.list({ prefix, cursor, limit: 1000 })
    const now = Date.now()
    const GRACE_PERIOD_MS = 15 * 60 * 1000
    const stale = page.objects
      .filter((object) => object.key !== draft.object_key && (now - object.uploaded.getTime() > GRACE_PERIOD_MS))
      .map((object) => object.key)
    if (stale.length) {
      await context.env.DATA_BUCKET.delete(stale)
      deleted += stale.length
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return json({ success: true, deleted }, 200, cors)
}

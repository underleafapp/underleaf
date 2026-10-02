import { getContextSessionUser, isAdminUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { parseJsonBody } from "../utils/request"
import { draftIdSchema } from "../utils/request-schemas"
import type { AdminEnv, ApiEnv, ObjectStorageEnv } from "../types/environment"
import { z } from "zod"
import { isRecoverableDraftObject } from "../utils/draft-commits"

type Env = ApiEnv & ObjectStorageEnv & AdminEnv
const cleanupRequestSchema = z.object({ draftId: draftIdSchema })

/** Operator endpoint suitable for a scheduled caller: removes orphaned
 * immutable versions for one V2 draft, retaining the committed pointer. */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const cors = getCorsHeaders(context.request.headers.get("Origin"))
  const session = await getContextSessionUser(context).catch(() => null)
  if (!session || !isAdminUser(session.user, context.env)) return json({ error: "Not found" }, 404, cors)
  const parsedBody = await parseJsonBody(context.request, cleanupRequestSchema, 4 * 1024, cors)
  if (!parsedBody.ok) return parsedBody.response
  const { draftId } = parsedBody.data

  const draft = await context.env.DB.prepare(
    "SELECT user_id, object_key FROM drafts WHERE id = ? AND document_version = 2",
  ).bind(draftId).first<{ user_id: string; object_key: string | null }>()
  if (!draft) return json({ error: "Draft not found" }, 404, cors)

  const prefix = `drafts/${draft.user_id}/${draftId}/versions/`
  let cursor: string | undefined
  let deleted = 0
  do {
    const page = await context.env.DATA_BUCKET.list({ prefix, cursor, limit: 1000 })
    const now = Date.now()
    const GRACE_PERIOD_MS = 15 * 60 * 1000
    for (const object of page.objects) {
      if (now - object.uploaded.getTime() <= GRACE_PERIOD_MS) continue
      // Re-read per candidate. Committed immutable objects are recovery
      // evidence and must never be classified as abandoned uploads.
      if (await isRecoverableDraftObject(context.env, draftId, object.key)) continue
      await context.env.DATA_BUCKET.delete(object.key)
      deleted += 1
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return json({ success: true, deleted }, 200, cors)
}

import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

function r2ImageKey(userId: string, draftId: string, blockId: string): string {
  return `drafts/${userId}/${draftId}/images/${blockId}`
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.AGENT_SESSIONS, ip, 10, 60, "drafts-migrate")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  try {
    const body = (await request.json()) as {
      drafts: Array<{
        id: string
        title: string
        blocks: unknown[]
        pdfOptions: Record<string, unknown>
        selectedId: string | null
        template?: string
        agentSessionId?: string
        updatedAt: number
        images?: Array<{
          blockId: string
          contentType: string
          filename: string
          base64: string
        }>
      }>
    }

    const draftList = body.drafts ?? []
    if (draftList.length === 0) {
      return json({ error: "No drafts provided" }, 400, cors)
    }

    const now = Date.now()
    let imported = 0
    let skipped = 0

    for (const draft of draftList) {
      try {
        const blocks = Array.isArray(draft.blocks) ? draft.blocks : []

        // Check if draft already exists — skip if remote is newer
        const existing = await env.DB.prepare(
          "SELECT updated_at FROM drafts WHERE id = ? AND user_id = ?"
        ).bind(draft.id, userId).first<{ updated_at: number }>()

        if (existing && existing.updated_at >= draft.updatedAt) {
          skipped++
          continue
        }

        // Store draft JSON in R2
        const draftData = {
          title: draft.title,
          pdfOptions: draft.pdfOptions ?? {},
          blocks,
          selectedId: draft.selectedId,
          template: draft.template,
          agentSessionId: draft.agentSessionId,
          updatedAt: draft.updatedAt,
        }

        await env.RELEASES_BUCKET.put(r2Key(userId, draft.id), JSON.stringify(draftData), {
          httpMetadata: { contentType: "application/json" },
        })

        // Upload images
        if (draft.images) {
          for (const img of draft.images) {
            const binary = Uint8Array.from(atob(img.base64), c => c.charCodeAt(0))
            await env.RELEASES_BUCKET.put(r2ImageKey(userId, draft.id, img.blockId), binary, {
              httpMetadata: {
                contentType: img.contentType,
                contentDisposition: `inline; filename="${img.filename}"`,
              },
            })
          }
        }

        // Upsert D1 index
        await env.DB.prepare(
          `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             title = excluded.title,
             updated_at = excluded.updated_at,
             block_count = excluded.block_count,
             selected_id = excluded.selected_id,
             pdf_options = excluded.pdf_options,
             template = excluded.template,
             agent_session_id = excluded.agent_session_id`
        ).bind(
          draft.id,
          userId,
          draft.title,
          draft.updatedAt,
          blocks.length,
          draft.selectedId ?? "",
          JSON.stringify(draft.pdfOptions ?? {}),
          draft.template ?? null,
          draft.agentSessionId ?? null,
          now,
        ).run()

        imported++
      } catch (draftErr) {
        logger.error("Failed to migrate draft", { error: draftErr instanceof Error ? draftErr.message : String(draftErr), draftId: draft.id })
        skipped++
      }
    }

    return json({ imported, skipped }, 200, cors)
  } catch (err) {
    logger.error("Failed to migrate drafts", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
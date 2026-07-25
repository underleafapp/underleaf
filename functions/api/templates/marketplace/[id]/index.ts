import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/cors"
import type { Logger } from "../../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const templateId = params.id as string
  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const template = await env.DB.prepare(
      "SELECT * FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<Record<string, unknown>>()

    if (!template) return json({ error: "Template not found" }, 404, cors)

    const sessionUser = await getSessionUser(request, env).catch(() => null)
    let hasUpvoted = false
    if (sessionUser) {
      const upvote = await env.DB.prepare(
        "SELECT 1 FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?"
      ).bind(templateId, sessionUser.user.id).first()
      hasUpvoted = !!upvote
    }

    return json({ template, hasUpvoted }, 200, cors)
  } catch (err) {
    logger.error("Failed to get template", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  const templateId = params.id as string
  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const existing = await env.DB.prepare(
      "SELECT author_id FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<{ author_id: string }>()

    if (!existing) return json({ error: "Template not found" }, 404, cors)
    if (existing.author_id !== sessionUser.user.id) {
      return json({ error: "You can only edit your own templates" }, 403, cors)
    }

    const body = (await request.json()) as Record<string, unknown>
    const now = Math.floor(Date.now() / 1000)

    await env.DB.prepare(
      `UPDATE marketplace_templates SET
        name = ?, description = ?, category = ?, icon = ?,
        initial_blocks = ?, pdf_defaults = ?, style_defaults = ?,
        preamble = ?, tags = ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      body.name ?? existing,
      (body.description as string) ?? "",
      (body.category as string) ?? "custom",
      (body.icon as string) ?? null,
      JSON.stringify(body.initialBlocks ?? "[]"),
      body.pdfDefaults ? JSON.stringify(body.pdfDefaults) : null,
      body.styleDefaults ? JSON.stringify(body.styleDefaults) : null,
      (body.preamble as string) ?? null,
      JSON.stringify((body.tags as string[]) ?? []),
      now,
      templateId,
    ).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to update template", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  const templateId = params.id as string
  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const existing = await env.DB.prepare(
      "SELECT author_id FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<{ author_id: string }>()

    if (!existing) return json({ error: "Template not found" }, 404, cors)
    if (existing.author_id !== sessionUser.user.id) {
      return json({ error: "You can only delete your own templates" }, 403, cors)
    }

    await env.DB.prepare("DELETE FROM marketplace_templates WHERE id = ?").bind(templateId).run()
    await env.DB.prepare("DELETE FROM marketplace_template_upvotes WHERE template_id = ?").bind(templateId).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete template", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

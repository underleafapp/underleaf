import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { truncate, serializedSize, MAX_MARKETPLACE_CONTENT, MAX_MARKETPLACE_PREAMBLE, MAX_MARKETPLACE_TAGS, MAX_MARKETPLACE_TAG_LENGTH, MAX_MARKETPLACE_NAME, MAX_MARKETPLACE_DESCRIPTION } from "../../../utils/limits"
import { CONTENT_SCHEMA as documentContentSchema } from "@underleaf/document-core/schema"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import { parseJsonBody } from "../../../utils/request"
import { z } from "zod"
import type { Logger } from "../../../utils/logger"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv

const marketplaceUpdateSchema = z.record(z.string(), z.unknown())

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export async function handleMarketplaceTemplateGet(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: { user: User } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const template = await env.DB.prepare(
      "SELECT * FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<Record<string, unknown>>()

    if (!template) return json({ error: "Template not found" }, 404, cors)

    let hasUpvoted = false
    if (sessionUser) {
      const upvote = await env.DB.prepare(
        "SELECT 1 FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?"
      ).bind(templateId, sessionUser.user.id).first()
      hasUpvoted = !!upvote
    }

    return json({ template, hasUpvoted }, 200, cors)
  } catch (err) {
    logger.error("Failed to get template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const sessionUser = await Promise.resolve(getSessionUser(context.request, context.env)).catch(() => null)
  return handleMarketplaceTemplateGet(
    context.request,
    context.env,
    context.params.id as string | undefined,
    sessionUser,
    getLogger(context),
  )
}

export async function handleMarketplaceTemplateUpdate(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: { user: User } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const existing = await env.DB.prepare(
      "SELECT author_id FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<{ author_id: string }>()

    if (!existing) return json({ error: "Template not found" }, 404, cors)
    if (existing.author_id !== sessionUser.user.id) {
      return json({ error: "You can only edit your own templates" }, 403, cors)
    }

    const parsedBody = await parseJsonBody(request, marketplaceUpdateSchema, MAX_MARKETPLACE_CONTENT + 128 * 1024, cors)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data
    const now = Math.floor(Date.now() / 1000)

    const contentValidation = documentContentSchema.safeParse(body.content)
    if (!contentValidation.success) return json({ error: "A valid Plate content value is required" }, 400, cors)
    const content = JSON.stringify(contentValidation.data)
    if (content.length > MAX_MARKETPLACE_CONTENT) {
      return json({ error: `Template content exceeds ${(MAX_MARKETPLACE_CONTENT / 1024 / 1024).toFixed(1)} MB limit` }, 400, cors)
    }

    const tags = Array.isArray(body.tags)
      ? (body.tags as unknown[])
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim().slice(0, MAX_MARKETPLACE_TAG_LENGTH))
          .filter(Boolean)
          .slice(0, MAX_MARKETPLACE_TAGS)
      : []

    await env.DB.prepare(
      `UPDATE marketplace_templates SET
        name = ?, description = ?, category = ?, icon = ?,
        content = ?, pdf_defaults = ?, style_defaults = ?,
        preamble = ?, tags = ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      typeof body.name === "string" && body.name.trim() ? truncate(body.name, MAX_MARKETPLACE_NAME) : "Untitled Template",
      truncate(body.description, MAX_MARKETPLACE_DESCRIPTION),
      truncate(body.category, 50),
      truncate(body.icon, 200) || null,
      content,
      body.pdfDefaults && serializedSize(body.pdfDefaults) <= 64 * 1024 ? JSON.stringify(body.pdfDefaults) : null,
      body.styleDefaults && serializedSize(body.styleDefaults) <= 64 * 1024 ? JSON.stringify(body.styleDefaults) : null,
      body.preamble ? truncate(body.preamble, MAX_MARKETPLACE_PREAMBLE) : null,
      JSON.stringify(tags),
      now,
      templateId,
    ).run()

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to update template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export async function handleMarketplaceTemplateDelete(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: { user: User } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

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
    logger.error("Failed to delete template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** Pages compatibility adapters for direct endpoint tests and local tooling. */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleMarketplaceTemplateUpdate(
    context.request,
    context.env,
    context.params.id as string | undefined,
    sessionUser,
    getLogger(context),
  )
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleMarketplaceTemplateDelete(
    context.request,
    context.env,
    context.params.id as string | undefined,
    sessionUser,
    getLogger(context),
  )
}

import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { MAX_MARKETPLACE_CONTENT } from "../../../utils/limits"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import type { AgentActor } from "../../../auth/agent-service"
import { changeEventStatement } from "../../../utils/change-feed"
import { readJsonBody } from "../../../utils/limits"
import { findMutationReceipt, mutationReceiptStatement, mutationRequestHash, replayedResult, validOperationId } from "../../../utils/mutation-receipts"
import { marketplaceRevision, marketplaceRow, normalizeMarketplacePayload, normalizedMarketplaceRevision, type MarketplacePayload, type MarketplaceTemplateRow } from "../../../templates/marketplace-revision"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv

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
  sessionUser: { user: User; actor?: AgentActor } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const parsedBody = await readJsonBody<Record<string, unknown>>(request, MAX_MARKETPLACE_CONTENT + 128 * 1024, cors)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.body as Record<string, unknown>
    const operationId = body.operationId
    const guarded = Boolean(sessionUser.actor) || operationId !== undefined
    if (guarded && !validOperationId(operationId)) return json({ error: "A valid operationId is required", code: "INVALID_OPERATION_ID" }, 400, cors)
    const expectedRevision = body.expectedRevision
    if (expectedRevision !== undefined && (typeof expectedRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(expectedRevision))) {
      return json({ error: "A valid expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }
    if (guarded && !expectedRevision) return json({ error: "A valid expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    const userId = sessionUser.user.id
    const resourceId = `marketplace-template.publish:${templateId}`
    let payload: MarketplacePayload | undefined
    let requestHash: string | undefined

    if (guarded) {
      const normalized = normalizeMarketplacePayload({ ...body, id: templateId })
      if (!normalized.ok) return json({ error: normalized.message }, 400, cors)
      payload = normalized.payload
      requestHash = await mutationRequestHash({
        action: "marketplace-template.publish", template: payload, expectedRevision,
      })
      if (operationId && requestHash) {
        const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
        if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
        if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
      }
    }

    const existing = await env.DB.prepare("SELECT * FROM marketplace_templates WHERE id = ?")
      .bind(templateId).first<MarketplaceTemplateRow>()
    if (!existing) return json({ error: "Template not found" }, 404, cors)
    if (existing.author_id !== userId) {
      return json({ error: "You can only edit your own templates" }, 403, cors)
    }
    // Resolve ownership first for browser calls so incomplete replacement
    // bodies still receive the correct missing/foreign-resource response.
    if (!payload) {
      const normalized = normalizeMarketplacePayload({ ...body, id: templateId })
      if (!normalized.ok) return json({ error: normalized.message }, 400, cors)
      payload = normalized.payload
    }
    if (guarded && (!expectedRevision || await marketplaceRevision(existing) !== expectedRevision)) {
      return json({ error: "Template changed; read it before updating", code: "STALE_REVISION" }, 409, cors)
    }
    if (!payload) throw new Error("Validated marketplace template payload is unavailable")

    const now = Math.floor(Date.now() / 1000)
    const base = marketplaceRow(payload, {
      id: userId,
      name: sessionUser.user.name,
      avatarUrl: sessionUser.user.avatar_url,
    }, now)
    const row = {
      ...base,
      featured: existing.featured ?? 0,
      usage_count: existing.usage_count ?? 0,
      upvotes: existing.upvotes ?? 0,
      author_name: existing.author_name ?? base.author_name,
      author_avatar: existing.author_avatar ?? base.author_avatar,
      created_at: existing.created_at ?? base.created_at,
    }
    const revision = await normalizedMarketplaceRevision(payload)
    const result = { success: true, template: row, revision, ...(guarded && operationId ? { operationId, replayed: false } : {}) }
    const statements: D1PreparedStatement[] = [env.DB.prepare(`UPDATE marketplace_templates SET
        name = ?, description = ?, category = ?, icon = ?, content = ?, pdf_defaults = ?, variables = ?,
        style_defaults = ?, preamble = ?, tags = ?, updated_at = ?
      WHERE id = ? AND author_id = ? AND updated_at = ? AND name = ? AND description = ? AND content = ?
        AND pdf_defaults IS ? AND variables = ? AND style_defaults IS ? AND preamble IS ?`)
      .bind(row.name, row.description, row.category, row.icon, row.content, row.pdf_defaults, row.variables,
        row.style_defaults, row.preamble, row.tags, now, templateId, userId, existing.updated_at,
        existing.name, existing.description, existing.content, existing.pdf_defaults, existing.variables,
        existing.style_defaults, existing.preamble)]
    if (guarded && operationId && requestHash) {
      statements.push(mutationReceiptStatement(env.DB, {
        userId, resourceId, operationId, requestHash, resultJson: JSON.stringify(result), createdAt: now * 1000,
      }))
    }
    statements.push(changeEventStatement(env.DB, {
      userId, type: "template.updated",
      actor: sessionUser.actor ?? { type: "user", userId, name: sessionUser.user.name ?? undefined },
      occurredAt: now * 1000,
      payload: { templateId, ...(guarded && operationId ? { operationId } : {}) },
      onlyIfPreviousStatementChanged: true,
    }))
    const committed = await env.DB.batch(statements)
    if ((committed[0]?.meta.changes ?? 0) !== 1) {
      if (guarded && operationId && requestHash) {
        const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
        if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
        if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
        return json({ error: "Template changed; read it before updating", code: "STALE_REVISION" }, 409, cors)
      }
      return json({ error: "Template changed; read it before updating", code: "STALE_REVISION" }, 409, cors)
    }
    return json(guarded && operationId ? result : { success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to update template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export async function handleMarketplaceTemplateDelete(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: { user: User; actor?: AgentActor } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const hasBody = request.headers.get("Content-Type")?.includes("application/json") === true
    let requestBody: Record<string, unknown> = {}
    if (sessionUser.actor || hasBody) {
      const parsed = await readJsonBody<Record<string, unknown>>(request, 16_384, cors)
      if (!parsed.ok) return parsed.response
      requestBody = parsed.body as Record<string, unknown>
    }
    const operationId = requestBody.operationId
    const guarded = Boolean(sessionUser.actor) || operationId !== undefined
    if (guarded && !validOperationId(operationId)) return json({ error: "A valid operationId is required", code: "INVALID_OPERATION_ID" }, 400, cors)
    const expectedRevision = requestBody.expectedRevision
    if (guarded && (typeof expectedRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(expectedRevision))) {
      return json({ error: "A valid expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }

    const userId = sessionUser.user.id
    const resourceId = `marketplace-template.delete:${templateId}`
    const requestHash = guarded && operationId && expectedRevision
      ? await mutationRequestHash({ action: "marketplace-template.delete", templateId, expectedRevision })
      : undefined
    if (guarded && operationId && requestHash) {
      const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
      if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
      if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
    }

    const existing = await env.DB.prepare("SELECT * FROM marketplace_templates WHERE id = ?")
      .bind(templateId).first<MarketplaceTemplateRow>()
    if (!existing) return json({ error: "Template not found" }, 404, cors)
    if (existing.author_id !== userId) {
      return json({ error: "You can only delete your own templates" }, 403, cors)
    }
    const revision = await marketplaceRevision(existing)
    if (guarded && expectedRevision !== revision) return json({ error: "Template changed; read it before deleting", code: "STALE_REVISION" }, 409, cors)
    const result = { success: true, deleted: true, templateId, revision, ...(guarded && operationId ? { operationId, replayed: false } : {}) }
    const now = Date.now()
    const deleteSql = guarded
      ? env.DB.prepare(`DELETE FROM marketplace_templates WHERE id = ? AND author_id = ? AND updated_at = ?
          AND name = ? AND description = ? AND content = ? AND pdf_defaults IS ? AND variables = ?
          AND style_defaults IS ? AND preamble IS ?`)
        .bind(templateId, userId, existing.updated_at, existing.name, existing.description, existing.content,
          existing.pdf_defaults, existing.variables, existing.style_defaults, existing.preamble)
      : env.DB.prepare("DELETE FROM marketplace_templates WHERE id = ? AND author_id = ?").bind(templateId, userId)
    const statements: D1PreparedStatement[] = [deleteSql]
    if (guarded && operationId && requestHash) {
      statements.push(mutationReceiptStatement(env.DB, {
        userId, resourceId, operationId, requestHash, resultJson: JSON.stringify(result), createdAt: now,
      }))
    }
    statements.push(changeEventStatement(env.DB, {
      userId, type: "template.unpublished",
      actor: sessionUser.actor ?? { type: "user", userId, name: sessionUser.user.name ?? undefined },
      occurredAt: now,
      payload: { templateId, ...(guarded && operationId ? { operationId } : {}) },
      onlyIfPreviousStatementChanged: true,
    }))
    statements.push(env.DB.prepare("DELETE FROM marketplace_template_upvotes WHERE template_id = ?").bind(templateId))
    const committed = await env.DB.batch(statements)
    if ((committed[0]?.meta.changes ?? 0) !== 1) {
      if (guarded && operationId && requestHash) {
        const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
        if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
        if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
        return json({ error: "Template changed; read it before deleting", code: "STALE_REVISION" }, 409, cors)
      }
      return json({ error: "Template not found" }, 404, cors)
    }
    return json(guarded && operationId ? result : { success: true }, 200, cors)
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

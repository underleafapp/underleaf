import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { readJsonBody } from "../../../utils/limits"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import type { AgentActor } from "../../../auth/agent-service"
import { changeEventStatement } from "../../../utils/change-feed"
import { findMutationReceipt, mutationRequestHash, replayedResult, validOperationId } from "../../../utils/mutation-receipts"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv
type SessionUser = { user: User; actor?: AgentActor }

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export async function handleMarketplaceUpvote(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  const userRateLimit = await isRateLimited(env.DB, sessionUser.user.id, 30, 60, "marketplace_upvote")
  const ip = request.headers.get("CF-Connecting-IP")
  const ipRateLimit = ip
    ? await isRateLimited(env.DB, ip, 60, 60, "marketplace_upvote_ip")
    : { limited: false, retryAfter: null }
  const rateLimit = userRateLimit.limited ? userRateLimit : ipRateLimit
  if (userRateLimit.limited || ipRateLimit.limited) {
    return json({ error: "Too many requests" }, 429, { ...cors, "Retry-After": String(rateLimit.retryAfter ?? 60) })
  }

  if (!templateId || templateId.length > 128) return json({ error: "Missing or invalid template id" }, 400, cors)

  try {
    const hasBody = request.headers.get("Content-Type")?.includes("application/json") === true
    let body: Record<string, unknown> = {}
    if (sessionUser.actor || hasBody) {
      const parsed = await readJsonBody<Record<string, unknown>>(request, 16_384, cors)
      if (!parsed.ok) return parsed.response
      body = parsed.body as Record<string, unknown>
    }
    const operationId = body.operationId
    const guarded = Boolean(sessionUser.actor) || operationId !== undefined
    if (guarded && !validOperationId(operationId)) {
      return json({ error: "A valid operationId is required", code: "INVALID_OPERATION_ID" }, 400, cors)
    }

    const userId = sessionUser.user.id
    const resourceId = `marketplace-template.upvote:${templateId}`
    const requestHash = guarded ? await mutationRequestHash({ action: "marketplace-template.upvote", templateId }) : undefined
    if (guarded && operationId && requestHash) {
      const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
      if (receipt.kind === "reused") return json({ error: "operationId was already used with different arguments", code: "OPERATION_ID_REUSED" }, 409, cors)
      if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
    }

    const template = await env.DB.prepare("SELECT id, author_id FROM marketplace_templates WHERE id = ?")
      .bind(templateId).first<{ id: string; author_id: string }>()
    if (!template) return json({ error: "Template not found" }, 404, cors)
    if (template.author_id === userId) return json({ error: "You can't upvote your own template" }, 403, cors)

    if (guarded && operationId && requestHash) {
      const now = Date.now()
      const statements: D1PreparedStatement[] = [
        env.DB.prepare(`INSERT OR IGNORE INTO marketplace_template_upvotes (template_id, user_id, created_at)
          SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM marketplace_templates WHERE id = ? AND author_id <> ?)`)
          .bind(templateId, userId, Math.floor(now / 1000), templateId, userId),
        env.DB.prepare("UPDATE marketplace_templates SET upvotes = upvotes + 1 WHERE id = ? AND changes() > 0")
          .bind(templateId),
        env.DB.prepare(`INSERT OR IGNORE INTO document_lifecycle_receipts
            (user_id, resource_id, operation_id, request_hash, result_json, created_at)
          SELECT ?, ?, ?, ?, json_object('upvoted', json('true'), 'hasUpvoted', json('true'),
            'upvotes', (SELECT upvotes FROM marketplace_templates WHERE id = ?), 'templateId', ?, 'operationId', ?), ?
          WHERE EXISTS (SELECT 1 FROM marketplace_templates WHERE id = ?)`)
          .bind(userId, resourceId, operationId, requestHash, templateId, templateId, operationId, now, templateId),
        changeEventStatement(env.DB, {
          userId,
          type: "template.updated",
          actor: sessionUser.actor ?? { type: "user", userId, name: sessionUser.user.name ?? undefined },
          occurredAt: now,
          payload: { templateId, upvoted: true, operationId },
          onlyIfPreviousStatementChanged: true,
        }),
      ]
      const committed = await env.DB.batch(statements)
      const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
      if (receipt.kind === "replay") {
        return json({ ...receipt.result, replayed: (committed[2]?.meta.changes ?? 0) !== 1 }, 200, cors)
      }
      if (receipt.kind === "reused") return json({ error: "operationId was already used with different arguments", code: "OPERATION_ID_REUSED" }, 409, cors)
      return json({ error: "Template is no longer available", code: "TARGET_NOT_FOUND" }, 404, cors)
    }

    const existingUpvote = await env.DB.prepare(
      "SELECT 1 FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?",
    ).bind(templateId, userId).first()
    const now = Math.floor(Date.now() / 1000)
    const actor = sessionUser.actor ?? { type: "user" as const, userId, name: sessionUser.user.name ?? undefined }
    const mutation = existingUpvote
      ? env.DB.prepare("DELETE FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?")
        .bind(templateId, userId)
      : env.DB.prepare(`INSERT OR IGNORE INTO marketplace_template_upvotes (template_id, user_id, created_at)
          SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM marketplace_templates WHERE id = ? AND author_id <> ?)`)
        .bind(templateId, userId, now, templateId, userId)
    const update = existingUpvote
      ? env.DB.prepare("UPDATE marketplace_templates SET upvotes = MAX(0, upvotes - 1) WHERE id = ? AND changes() > 0").bind(templateId)
      : env.DB.prepare("UPDATE marketplace_templates SET upvotes = upvotes + 1 WHERE id = ? AND changes() > 0").bind(templateId)
    await env.DB.batch([
      mutation,
      update,
      changeEventStatement(env.DB, {
        userId,
        type: "template.updated",
        actor,
        occurredAt: Date.now(),
        payload: { templateId, upvoted: !existingUpvote },
        onlyIfPreviousStatementChanged: true,
      }),
    ])
    const updated = await env.DB.prepare("SELECT upvotes FROM marketplace_templates WHERE id = ?")
      .bind(templateId).first<{ upvotes: number }>()
    return json({ upvoted: !existingUpvote, upvotes: updated?.upvotes ?? 0 }, 200, cors)
  } catch (err) {
    logger.error("Failed to update template upvote", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env)
  return handleMarketplaceUpvote(
    context.request,
    context.env,
    context.params.id as string | undefined,
    sessionUser,
    getLogger(context),
  )
}

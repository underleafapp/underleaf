import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { readJsonBody } from "../../../utils/limits"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import type { AgentActor } from "../../../auth/agent-service"
import { changeEventStatement } from "../../../utils/change-feed"
import { ensurePersonalTemplateMigration, PERSONAL_TEMPLATE_SCHEMA } from "../../../templates/personal-storage"
import { templateRevision } from "@underleaf/document-core/templates"
import { findMutationReceipt, mutationReceiptStatement, mutationRequestHash, replayedResult, validOperationId } from "../../../utils/mutation-receipts"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv
type SessionUser = { user: User; actor?: AgentActor }

export async function handleTemplateDelete(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "templates")
  if (limited) return json({ error: "Too many requests" }, 429, cors)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  if (!templateId || templateId.length > 128) return json({ error: "Missing or invalid template id" }, 400, cors)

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
    if (guarded && !validOperationId(operationId)) {
      return json({ error: "A valid operationId is required", code: "INVALID_OPERATION_ID" }, 400, cors)
    }
    const expectedRevision = requestBody.expectedRevision
    if (guarded && (typeof expectedRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(expectedRevision))) {
      return json({ error: "A valid expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }
    if (!guarded && expectedRevision !== undefined && (typeof expectedRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(expectedRevision))) {
      return json({ error: "A valid expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }

    const userId = sessionUser.user.id
    await ensurePersonalTemplateMigration(env.DB, env.AGENT_SESSIONS, userId)
    const requestHash = guarded && operationId && expectedRevision
      ? await mutationRequestHash({ action: "personal-template.delete", templateId, expectedRevision })
      : undefined
    const resourceId = `personal-template.delete:${templateId}`
    if (guarded && operationId && requestHash) {
      const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
      if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
      if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
    }

    const row = await env.DB.prepare("SELECT data_json FROM personal_templates WHERE user_id = ? AND id = ?")
      .bind(userId, templateId).first<{ data_json: string }>()
    if (!row) return json({ error: "Template not found" }, 404, cors)
    let rawTemplate: unknown
    try { rawTemplate = JSON.parse(row.data_json) } catch { throw new Error("Stored personal template is not valid JSON") }
    const parsedTemplate = PERSONAL_TEMPLATE_SCHEMA.safeParse(rawTemplate)
    if (!parsedTemplate.success || parsedTemplate.data.id !== templateId) throw new Error("Stored personal template failed validation")
    const revision = await templateRevision(parsedTemplate.data)
    if (guarded && expectedRevision !== revision) {
      return json({ error: "Template changed; read it before deleting", code: "STALE_REVISION" }, 409, cors)
    }

    const now = Date.now()
    const resultJson = guarded && operationId && requestHash
      ? JSON.stringify({ success: true, operationId, revision, replayed: false })
      : undefined
    const statements: D1PreparedStatement[] = [
      env.DB.prepare("DELETE FROM personal_templates WHERE user_id = ? AND id = ? AND data_json = ?")
        .bind(userId, templateId, row.data_json),
    ]
    if (guarded && operationId && requestHash && resultJson) {
      statements.push(mutationReceiptStatement(env.DB, {
        userId, resourceId, operationId, requestHash, resultJson, createdAt: now,
      }))
    }
    statements.push(changeEventStatement(env.DB, {
      userId,
      type: "template.deleted",
      actor: sessionUser.actor ?? { type: "user", userId, name: sessionUser.user.name ?? undefined },
      occurredAt: now,
      payload: { templateId, ...(guarded && operationId ? { operationId } : {}) },
      onlyIfPreviousStatementChanged: true,
    }))
    const batch = await env.DB.batch(statements)
    if ((batch[0]?.meta.changes ?? 0) !== 1) {
      if (guarded && operationId && requestHash) {
        const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
        if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
        if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
        return json({ error: "Template changed; read it before deleting", code: "STALE_REVISION" }, 409, cors)
      }
      return json({ error: "Template not found" }, 404, cors)
    }
    return json(guarded && operationId
      ? { success: true, operationId, revision, replayed: false }
      : { success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleTemplateDelete(
    context.request,
    context.env,
    context.params.id as string | undefined,
    sessionUser,
    getLogger(context),
  )
}

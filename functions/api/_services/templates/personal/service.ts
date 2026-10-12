import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_TEMPLATES, MAX_TEMPLATE_SIZE } from "../../../utils/limits"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import type { AgentActor } from "../../../auth/agent-service"
import { changeEventStatement } from "../../../utils/change-feed"
import { ensurePersonalTemplateMigration, listPersonalTemplates, PERSONAL_TEMPLATE_SCHEMA } from "../../../templates/personal-storage"
import { templateRevision } from "@underleaf/document-core/templates"
import { findMutationReceipt, mutationReceiptStatement, mutationRequestHash, replayedResult, validOperationId } from "../../../utils/mutation-receipts"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv
type SessionUser = { user: User; actor?: AgentActor }

function eventActor(sessionUser: SessionUser): AgentActor {
  return sessionUser.actor ?? { type: "user", userId: sessionUser.user.id, name: sessionUser.user.name ?? undefined }
}

/** Read the account's bounded, validated template collection from D1. */
export async function handleTemplateList(
  request: Request,
  env: Env,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "templates")
  if (limited) return json({ error: "Too many requests" }, 429, cors)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  try {
    await ensurePersonalTemplateMigration(env.DB, env.AGENT_SESSIONS, sessionUser.user.id)
    const templates = await listPersonalTemplates(env.DB, sessionUser.user.id)
    return json({ templates }, 200, cors)
  } catch (error) {
    logger.error("Failed to list templates", { error })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** Validate and commit one personal template together with its change event. */
export async function handleTemplateSave(
  request: Request,
  env: Env,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "templates")
  if (limited) return json({ error: "Too many requests" }, 429, cors)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  try {
    const parsedBody = await readJsonBody<unknown>(request, MAX_TEMPLATE_SIZE + 64 * 1024, cors)
    if (!parsedBody.ok) return parsedBody.response
    const parsedTemplate = PERSONAL_TEMPLATE_SCHEMA.safeParse(parsedBody.body)
    if (!parsedTemplate.success) return json({ error: "A valid template id, name, and Plate content are required" }, 400, cors)

    const template = { ...parsedTemplate.data, category: "custom", updatedAt: Date.now() }
    if (serializedSize(template) > MAX_TEMPLATE_SIZE) {
      return json({ error: `Template exceeds ${(MAX_TEMPLATE_SIZE / 1024 / 1024).toFixed(1)} MB limit` }, 400, cors)
    }

    const userId = sessionUser.user.id
    await ensurePersonalTemplateMigration(env.DB, env.AGENT_SESSIONS, userId)
    const requestBody = parsedBody.body as Record<string, unknown>
    const operationId = requestBody.operationId
    const guarded = Boolean(sessionUser.actor) || operationId !== undefined
    if (guarded && !validOperationId(operationId)) {
      return json({ error: "A valid operationId is required", code: "INVALID_OPERATION_ID" }, 400, cors)
    }
    const expectedRevision = requestBody.expectedRevision
    if (expectedRevision !== undefined && (typeof expectedRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(expectedRevision))) {
      return json({ error: "A valid expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }

    const currentRevision = await templateRevision(template)
    const requestHash = guarded ? await mutationRequestHash({
      action: "personal-template.save",
      templateId: template.id,
      template: {
        name: template.name,
        description: template.description ?? "",
        content: template.content,
        pdfDefaults: template.pdfDefaults ?? {},
        variables: template.variables ?? [],
        styleDefaults: template.styleDefaults ?? {},
        preamble: template.preamble ?? "",
      },
      expectedRevision: expectedRevision ?? null,
    }) : undefined
    const resourceId = `personal-template.save:${template.id}`
    if (guarded && requestHash && typeof operationId === "string") {
      const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
      if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
      if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
    }

    const existing = await env.DB.prepare("SELECT id, data_json FROM personal_templates WHERE user_id = ? AND id = ?")
      .bind(userId, template.id).first<{ id: string; data_json: string }>()
    if (!existing) {
      const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM personal_templates WHERE user_id = ?")
        .bind(userId).first<{ count: number }>()
      if ((count?.count ?? 0) >= MAX_TEMPLATES) {
        return json({ error: `You can save up to ${MAX_TEMPLATES} templates. Delete one to save a new template.` }, 400, cors)
      }
    }

    if (guarded && existing) {
      let currentTemplate: unknown
      try { currentTemplate = JSON.parse(existing.data_json) } catch { throw new Error("Stored personal template is not valid JSON") }
      const parsedCurrent = PERSONAL_TEMPLATE_SCHEMA.safeParse(currentTemplate)
      if (!parsedCurrent.success) throw new Error("Stored personal template failed validation")
      if (!expectedRevision || await templateRevision(parsedCurrent.data) !== expectedRevision) {
        return json({ error: "Template changed; read it before saving", code: "STALE_REVISION" }, 409, cors)
      }
    } else if (guarded && expectedRevision) {
      return json({ error: "Template does not exist at the expected revision", code: "STALE_REVISION" }, 409, cors)
    }

    const now = Date.now()
    const actor = eventActor(sessionUser)
    const resultJson = guarded && operationId && requestHash
      ? JSON.stringify({ template, revision: currentRevision, operationId, replayed: false })
      : undefined
    const write = existing && guarded
      ? env.DB.prepare(`UPDATE personal_templates SET data_json = ?, updated_at = ?
          WHERE user_id = ? AND id = ? AND data_json = ?`)
        .bind(JSON.stringify(template), now, userId, template.id, existing.data_json)
      : existing
        ? env.DB.prepare(`INSERT INTO personal_templates (user_id, id, data_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (user_id, id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
          .bind(userId, template.id, JSON.stringify(template), now)
        : env.DB.prepare(`INSERT INTO personal_templates (user_id, id, data_json, updated_at)
            SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM personal_templates WHERE user_id = ?) < ?
            ON CONFLICT (user_id, id) DO NOTHING`)
          .bind(userId, template.id, JSON.stringify(template), now, userId, MAX_TEMPLATES)
    const statements: D1PreparedStatement[] = [write]
    if (guarded && operationId && requestHash && resultJson) {
      statements.push(mutationReceiptStatement(env.DB, {
        userId, resourceId, operationId, requestHash, resultJson, createdAt: now,
      }))
    }
    statements.push(changeEventStatement(env.DB, {
        userId,
        type: "template.saved",
        actor,
        occurredAt: now,
        payload: { templateId: template.id, ...(guarded && operationId ? { operationId } : {}) },
        onlyIfPreviousStatementChanged: true,
      }))
    const batch = await env.DB.batch(statements)
    if ((batch[0]?.meta.changes ?? 0) !== 1) {
      if (guarded && operationId && requestHash) {
        const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
        if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
        if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
        return json({ error: "Template changed; read it before saving", code: "STALE_REVISION" }, 409, cors)
      }
      if (!existing) return json({ error: `You can save up to ${MAX_TEMPLATES} templates. Delete one to save a new template.` }, 400, cors)
      throw new Error("Template save did not commit")
    }
    return json(guarded && operationId ? { template, revision: currentRevision, operationId, replayed: false } : { template }, 200, cors)
  } catch (error) {
    logger.error("Failed to save template", { error })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleTemplateList(context.request, context.env, sessionUser, getLogger(context))
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleTemplateSave(context.request, context.env, sessionUser, getLogger(context))
}

import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { readJsonBody, sanitizeInt, MAX_MARKETPLACE_CONTENT } from "../../../utils/limits"
import { topScoreExpression, decodeMarketplaceCursor, encodeMarketplaceCursor } from "../../../templates/marketplace/ranking"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"
import type { AgentActor } from "../../../auth/agent-service"
import { changeEventStatement } from "../../../utils/change-feed"
import { findMutationReceipt, mutationReceiptStatement, mutationRequestHash, replayedResult, validOperationId } from "../../../utils/mutation-receipts"
import { marketplaceRevision, marketplaceRow, normalizeMarketplacePayload, normalizedMarketplaceRevision, type MarketplaceTemplateRow } from "../../../templates/marketplace-revision"
import { ensurePersonalTemplateMigration, PERSONAL_TEMPLATE_SCHEMA } from "../../../templates/personal-storage"
import { templateRevision } from "@underleaf/document-core/templates"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv

const MAX_MARKETPLACE_REQUEST = MAX_MARKETPLACE_CONTENT + 128 * 1024
const MAX_TEMPLATE_ID_LENGTH = 128

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

/** Read the public marketplace listing and optionally annotate upvotes. */
export async function handleMarketplaceList(
  request: Request,
  env: Env,
  logger: Logger,
  sessionUser: { user: User } | null,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const url = new URL(request.url)
  const category = url.searchParams.get("category") || ""
  const sort = url.searchParams.get("sort") || "top"
  const search = url.searchParams.get("search") || ""
  const cursor = url.searchParams.get("cursor") || ""
  const limit = Math.min(sanitizeInt(url.searchParams.get("limit"), 20, 50), 50)

  logger.info("marketplace list request", { category, sort, search: search ? search.slice(0, 50) : "", hasCursor: !!cursor, limit })

  try {
    const topScore = topScoreExpression()
    let sql = `SELECT *, ${topScore} AS score FROM marketplace_templates WHERE 1=1`
    const params: unknown[] = []

    if (category && category !== "all") {
      sql += " AND category = ?"
      params.push(category)
    }

    if (search) {
      sql += " AND (name LIKE ? OR description LIKE ? OR tags LIKE ?)"
      const pattern = `%${search}%`
      params.push(pattern, pattern, pattern)
    }

    let orderClause: string
    let orderCol: string
    let valueDirection: "ASC" | "DESC"
    let cursorCol: "score" | "created_at" | "name" | "usage_count" | "upvotes"
    switch (sort) {
      case "top":
        orderClause = `${topScore} DESC, id DESC`
        orderCol = topScore
        cursorCol = "score"
        valueDirection = "DESC"
        break
      case "newest":
        orderClause = "created_at DESC, id DESC"
        orderCol = "created_at"
        cursorCol = "created_at"
        valueDirection = "DESC"
        break
      case "name":
        orderClause = "name ASC, id DESC"
        orderCol = "name"
        cursorCol = "name"
        valueDirection = "ASC"
        break
      case "usage":
        orderClause = "usage_count DESC, id DESC"
        orderCol = "usage_count"
        cursorCol = "usage_count"
        valueDirection = "DESC"
        break
      case "upvotes":
        orderClause = "upvotes DESC, id DESC"
        orderCol = "upvotes"
        cursorCol = "upvotes"
        valueDirection = "DESC"
        break
      default:
        orderClause = `${topScore} DESC, id DESC`
        orderCol = topScore
        cursorCol = "score"
        valueDirection = "DESC"
        break
    }

    sql += ` ORDER BY featured DESC, ${orderClause} LIMIT ?`
    params.push(limit + 1)

    if (cursor) {
      const decoded = decodeMarketplaceCursor(cursor)
      if (!decoded) return json({ error: "Invalid cursor" }, 400, cors)
      const valueComparator = valueDirection === "ASC" ? ">" : "<"
      const cursorPredicate = `(${orderCol} ${valueComparator} ? OR (${orderCol} = ? AND id < ?))`
      // Cursors produced by current versions include featured.  Accepting a
      // legacy cursor without it keeps old links usable, while new cursors
      // never skip/duplicate rows at the featured/non-featured boundary.
      const featuredPredicate = decoded.featured === undefined
        ? cursorPredicate
        : `(featured < ? OR (featured = ? AND ${cursorPredicate}))`
      sql = sql.replace(
        "WHERE 1=1",
        `WHERE 1=1 AND ${featuredPredicate}`
      )
      if (decoded.featured === undefined) {
        params.unshift(decoded.value, decoded.value, decoded.id)
      } else {
        params.unshift(decoded.featured, decoded.featured, decoded.value, decoded.value, decoded.id)
      }
      logger.info("marketplace cursor pagination", { sort, cursorValue: decoded.value, cursorId: decoded.id, featured: decoded.featured })
    }

    logger.info("marketplace SQL", { sql: sql.slice(0, 300), paramCount: params.length })

    const stmt = env.DB.prepare(sql).bind(...params)
    const result = await stmt.all<Record<string, unknown>>()

    const hasMore = result.results.length > limit
    const templates = hasMore ? result.results.slice(0, limit) : result.results

    logger.info("marketplace query result", { totalResults: result.results.length, returnedCount: templates.length, hasMore })

    let nextCursor: string | null = null
    if (hasMore && templates.length > 0) {
      const last = templates[templates.length - 1]
      nextCursor = encodeMarketplaceCursor({
        id: String(last.id),
        value: last[cursorCol] as number | string,
        featured: Number(last.featured ?? 0),
      })
    }

    // Attach the caller's upvote state so cards render correctly on reload.
    try {
      if (sessionUser && templates.length > 0) {
        const ids = templates.map((t) => String(t.id))
        const placeholders = ids.map(() => "?").join(",")
        const upvotedRows = await env.DB.prepare(
          `SELECT template_id FROM marketplace_template_upvotes WHERE user_id = ? AND template_id IN (${placeholders})`
        ).bind(sessionUser.user.id, ...ids).all<{ template_id: string }>()

        const upvoted = new Set((upvotedRows.results ?? []).map((r) => r.template_id))
        for (const t of templates) {
          t.hasUpvoted = upvoted.has(String(t.id))
        }
      }
    } catch (err) {
      logger.warn("Failed to attach upvote state", { error: err instanceof Error ? err.message : String(err) })
    }

    return json({ templates, nextCursor }, 200, cors)
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    const errorStack = err instanceof Error ? err.stack : undefined
    logger.error("Failed to list marketplace templates", { error: errorMessage, stack: errorStack?.slice(0, 500) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const sessionUser = await Promise.resolve(getSessionUser(context.request, context.env)).catch(() => null)
  return handleMarketplaceList(context.request, context.env, getLogger(context), sessionUser)
}

/** Publish a canonical document as a marketplace template. */
export async function handleMarketplacePublish(
  request: Request,
  env: Env,
  sessionUser: { user: User; actor?: AgentActor } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "marketplace_publish")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  if (sessionUser.user.plan !== "premium") {
    return json({ error: "Publishing to the marketplace requires a Premium plan" }, 403, cors)
  }

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_MARKETPLACE_REQUEST, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body as Record<string, unknown>
    const operationId = body.operationId
    const guarded = Boolean(sessionUser.actor) || operationId !== undefined
    if (guarded && !validOperationId(operationId)) return json({ error: "A valid operationId is required", code: "INVALID_OPERATION_ID" }, 400, cors)
    const sourceTemplateId = body.sourceTemplateId
    const sourceMode = sourceTemplateId !== undefined
    const sourceExpectedRevision = body.expectedSourceRevision ?? (sourceMode ? body.expectedRevision : undefined)
    const expectedMarketplaceRevision = sourceMode ? body.expectedMarketplaceRevision : body.expectedRevision
    if (sourceMode && (typeof sourceTemplateId !== "string" || !sourceTemplateId.trim() || sourceTemplateId.length > MAX_TEMPLATE_ID_LENGTH)) {
      return json({ error: "A valid sourceTemplateId is required", code: "INVALID_TEMPLATE_ID" }, 400, cors)
    }
    if (sourceMode && (typeof sourceExpectedRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(sourceExpectedRevision))) {
      return json({ error: "A valid expectedSourceRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }
    if (expectedMarketplaceRevision !== undefined && (typeof expectedMarketplaceRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(expectedMarketplaceRevision))) {
      return json({ error: "A valid expectedRevision is required", code: "INVALID_REVISION" }, 400, cors)
    }
    const userId = sessionUser.user.id
    const templateId = sourceMode ? sourceTemplateId as string : typeof body.id === "string" ? body.id.trim() : ""
    if (!templateId || templateId.length > MAX_TEMPLATE_ID_LENGTH) return json({ error: "Invalid template id" }, 400, cors)
    const resourceId = `marketplace-template.publish:${templateId}`
    const requestHash = guarded ? await mutationRequestHash(sourceMode ? {
      action: "marketplace-template.publish-source",
      sourceTemplateId: templateId,
      expectedSourceRevision: sourceExpectedRevision,
      tags: body.tags ?? [],
      expectedMarketplaceRevision: expectedMarketplaceRevision ?? null,
    } : {
      action: "marketplace-template.publish",
      template: body,
      expectedRevision: expectedMarketplaceRevision ?? null,
    }) : undefined
    if (guarded && operationId && requestHash) {
      const receipt = await findMutationReceipt(env.DB, userId, resourceId, operationId, requestHash)
      if (receipt.kind === "reused") return json({ error: "operationId was already used with different template data", code: "OPERATION_ID_REUSED" }, 409, cors)
      if (receipt.kind === "replay") return json(replayedResult(receipt.result), 200, cors)
    }

    let sourceDataJson: string | undefined
    let payloadInput = body
    if (sourceMode) {
      await ensurePersonalTemplateMigration(env.DB, env.AGENT_SESSIONS, userId)
      const source = await env.DB.prepare("SELECT data_json FROM personal_templates WHERE user_id = ? AND id = ?")
        .bind(userId, templateId).first<{ data_json: string }>()
      if (!source) return json({ error: "Source template not found", code: "TARGET_NOT_FOUND" }, 404, cors)
      let storedSource: unknown
      try { storedSource = JSON.parse(source.data_json) } catch { throw new Error("Stored personal template is not valid JSON") }
      const parsedSource = PERSONAL_TEMPLATE_SCHEMA.safeParse(storedSource)
      if (!parsedSource.success || parsedSource.data.id !== templateId) throw new Error("Stored personal template failed validation")
      if (await templateRevision(parsedSource.data) !== sourceExpectedRevision) {
        return json({ error: "Source template changed; read it before publishing", code: "STALE_REVISION" }, 409, cors)
      }
      sourceDataJson = source.data_json
      payloadInput = { ...body, ...parsedSource.data, id: templateId, tags: body.tags ?? parsedSource.data.tags ?? [] }
    }
    const normalized = normalizeMarketplacePayload(payloadInput)
    if (!normalized.ok) return json({ error: normalized.message }, 400, cors)
    if (normalized.payload.id !== templateId) return json({ error: "Template id does not match source", code: "INVALID_TEMPLATE_ID" }, 400, cors)

    const existing = await env.DB.prepare("SELECT * FROM marketplace_templates WHERE id = ?")
      .bind(templateId).first<MarketplaceTemplateRow>()
    if (existing && existing.author_id !== userId) return json({ error: "You can only publish or edit your own templates" }, 403, cors)
    if (guarded && existing && !sourceMode) {
      if (!expectedMarketplaceRevision || await marketplaceRevision(existing) !== expectedMarketplaceRevision) {
        return json({ error: "Template changed; read it before publishing", code: "STALE_REVISION" }, 409, cors)
      }
    } else if (guarded && existing && sourceMode && expectedMarketplaceRevision
      && await marketplaceRevision(existing) !== expectedMarketplaceRevision) {
      return json({ error: "Marketplace template changed; read it before publishing", code: "STALE_REVISION" }, 409, cors)
    } else if (guarded && !existing && expectedMarketplaceRevision) {
      return json({ error: "Template does not exist at the expected revision", code: "STALE_REVISION" }, 409, cors)
    }
    if (!guarded && existing) return json({ error: "A marketplace template with this id already exists" }, 409, cors)

    const now = Math.floor(Date.now() / 1000)
    const newRow = marketplaceRow(normalized.payload, {
      id: userId,
      name: sessionUser.user.name,
      avatarUrl: sessionUser.user.avatar_url,
    }, now)
    const row = existing ? {
      ...newRow,
      featured: existing.featured ?? 0,
      usage_count: existing.usage_count ?? 0,
      upvotes: existing.upvotes ?? 0,
      author_name: existing.author_name ?? newRow.author_name,
      author_avatar: existing.author_avatar ?? newRow.author_avatar,
      created_at: existing.created_at ?? newRow.created_at,
    } : newRow
    const revision = await normalizedMarketplaceRevision(normalized.payload)
    const output = { template: row, revision, ...(guarded && operationId ? { operationId, replayed: false } : {}) }
    const statements: D1PreparedStatement[] = []
    if (existing) {
      const update = `UPDATE marketplace_templates SET name = ?, description = ?, category = ?, icon = ?,
          content = ?, pdf_defaults = ?, variables = ?, style_defaults = ?, preamble = ?, tags = ?, updated_at = ?
        WHERE id = ? AND author_id = ? AND updated_at = ? AND name = ? AND description = ? AND content = ?
          AND pdf_defaults IS ? AND variables = ? AND style_defaults IS ? AND preamble IS ?`
      const values = [row.name, row.description, row.category, row.icon, row.content, row.pdf_defaults,
        row.variables, row.style_defaults, row.preamble, row.tags, now, templateId, userId, existing.updated_at,
        existing.name, existing.description, existing.content, existing.pdf_defaults, existing.variables,
        existing.style_defaults, existing.preamble]
      statements.push(sourceDataJson === undefined
        ? env.DB.prepare(update).bind(...values)
        : env.DB.prepare(`${update} AND EXISTS (
            SELECT 1 FROM personal_templates WHERE user_id = ? AND id = ? AND data_json = ?
          )`).bind(...values, userId, templateId, sourceDataJson))
    } else {
      const columns = `(id, name, description, category, icon, content, pdf_defaults, variables, style_defaults, preamble, tags,
           featured, usage_count, upvotes, author_id, author_name, author_avatar, created_at, updated_at)`
      const values = [row.id, row.name, row.description, row.category, row.icon, row.content, row.pdf_defaults,
        row.variables, row.style_defaults, row.preamble, row.tags, row.featured, row.usage_count, row.upvotes,
        row.author_id, row.author_name, row.author_avatar, row.created_at, row.updated_at]
      statements.push(sourceDataJson === undefined
        ? env.DB.prepare(`INSERT INTO marketplace_templates ${columns}
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO NOTHING`).bind(...values)
        : env.DB.prepare(`INSERT INTO marketplace_templates ${columns}
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM personal_templates WHERE user_id = ? AND id = ? AND data_json = ?)
            ON CONFLICT (id) DO NOTHING`).bind(...values, userId, templateId, sourceDataJson))
    }
    if (guarded && operationId && requestHash) {
      statements.push(mutationReceiptStatement(env.DB, {
        userId, resourceId, operationId, requestHash, resultJson: JSON.stringify(output), createdAt: now,
      }))
    }
    statements.push(changeEventStatement(env.DB, {
      userId,
      type: existing ? "template.updated" : "template.published",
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
        return json({ error: "Template changed; read it before publishing", code: "STALE_REVISION" }, 409, cors)
      }
      return json({ error: "A marketplace template with this id already exists" }, 409, cors)
    }

    return json(output, existing ? 200 : 201, cors)
  } catch (err) {
    logger.error("Failed to publish template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env)
  return handleMarketplacePublish(context.request, context.env, sessionUser, getLogger(context))
}

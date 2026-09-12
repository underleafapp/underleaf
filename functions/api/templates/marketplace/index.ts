import { getSessionUser, type User } from "../../utils/auth"
import { getCorsHeaders, json } from "../../utils/response"
import { isRateLimited } from "../../utils/rate-limit"
import { readJsonBody, sanitizeInt, truncate, serializedSize, MAX_MARKETPLACE_CONTENT, MAX_MARKETPLACE_PREAMBLE, MAX_MARKETPLACE_TAGS, MAX_MARKETPLACE_TAG_LENGTH, MAX_MARKETPLACE_NAME, MAX_MARKETPLACE_DESCRIPTION } from "../../utils/limits"
import { topScoreExpression, decodeMarketplaceCursor, encodeMarketplaceCursor } from "./ranking"
import { CONTENT_SCHEMA as documentContentSchema } from "@underleaf/document-core/schema"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../types/environment"
import { getLogger } from "../../types/context"
import type { Logger } from "../../utils/logger"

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
  sessionUser: { user: User } | null,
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
    const body = parsed.body
    if (typeof body.id !== "string" || body.id.trim().length === 0 || body.id.length > MAX_TEMPLATE_ID_LENGTH
      || typeof body.name !== "string" || body.name.trim().length === 0) {
      return json({ error: "Missing required fields: id, name" }, 400, cors)
    }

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

    const now = Math.floor(Date.now() / 1000)
    const template = {
      id: body.id.trim(),
      name: truncate(body.name, MAX_MARKETPLACE_NAME),
      description: truncate(body.description, MAX_MARKETPLACE_DESCRIPTION),
      category: truncate(body.category, 50),
      icon: truncate(body.icon, 200) || null,
      content,
      pdf_defaults: body.pdfDefaults && serializedSize(body.pdfDefaults) <= 64 * 1024 ? JSON.stringify(body.pdfDefaults) : null,
      style_defaults: body.styleDefaults && serializedSize(body.styleDefaults) <= 64 * 1024 ? JSON.stringify(body.styleDefaults) : null,
      preamble: body.preamble ? truncate(body.preamble, MAX_MARKETPLACE_PREAMBLE) : null,
      tags: JSON.stringify(tags),
      featured: 0,
      usage_count: 0,
      upvotes: 0,
      author_id: sessionUser.user.id,
      author_name: sessionUser.user.name ?? "Anonymous",
      author_avatar: sessionUser.user.avatar_url,
      created_at: now,
      updated_at: now,
    }

    await env.DB.prepare(
      `INSERT INTO marketplace_templates (id, name, description, category, icon, content, pdf_defaults, style_defaults, preamble, tags, featured, usage_count, upvotes, author_id, author_name, author_avatar, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      template.id, template.name, template.description, template.category,
      template.icon, template.content, template.pdf_defaults,
      template.style_defaults, template.preamble, template.tags,
      template.featured, template.usage_count, template.upvotes,
      template.author_id, template.author_name, template.author_avatar,
      template.created_at, template.updated_at,
    ).run()

    return json({ template }, 201, cors)
  } catch (err) {
    logger.error("Failed to publish template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env)
  return handleMarketplacePublish(context.request, context.env, sessionUser, getLogger(context))
}

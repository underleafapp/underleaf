import { getSessionUser } from "../../utils/auth"
import { getCorsHeaders, json } from "../../utils/cors"
import { isRateLimited } from "../../utils/rate-limit"
import type { Logger } from "../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const url = new URL(request.url)
  const category = url.searchParams.get("category") || ""
  const sort = url.searchParams.get("sort") || "upvotes"
  const search = url.searchParams.get("search") || ""
  const cursor = url.searchParams.get("cursor") || ""
  const limit = Math.min(parseInt(url.searchParams.get("limit") || "20", 10), 50)

  logger.info("marketplace list request", { category, sort, search: search ? search.slice(0, 50) : "", hasCursor: !!cursor, limit })

  try {
    let sql = "SELECT * FROM marketplace_templates WHERE 1=1"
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
    switch (sort) {
      case "newest":
        orderClause = "created_at DESC"
        break
      case "name":
        orderClause = "name ASC"
        break
      case "usage":
        orderClause = "usage_count DESC"
        break
      case "upvotes":
      default:
        orderClause = "upvotes DESC"
        break
    }

    sql += ` ORDER BY featured DESC, ${orderClause} LIMIT ?`
    params.push(limit + 1)

    if (cursor) {
      let decodedCursor: { id: string; value: number }
      try {
        decodedCursor = JSON.parse(atob(cursor))
      } catch {
        return json({ error: "Invalid cursor" }, 400, cors)
      }
      const orderCol = sort === "newest" ? "created_at" : sort === "usage" ? "usage_count" : "upvotes"
      sql = sql.replace("WHERE 1=1", `WHERE 1=1 AND (${orderCol} < ? OR (${orderCol} = ? AND id < ?))`)
      params.unshift(decodedCursor.value, decodedCursor.value, decodedCursor.id)
      logger.info("marketplace cursor pagination", { orderCol, cursorValue: decodedCursor.value, cursorId: decodedCursor.id })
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
      const orderCol = sort === "newest" ? "created_at" : sort === "usage" ? "usage_count" : "upvotes"
      nextCursor = btoa(JSON.stringify({ id: last.id, value: last[orderCol] }))
    }

    return json({ templates, nextCursor }, 200, cors)
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    const errorStack = err instanceof Error ? err.stack : undefined
    logger.error("Failed to list marketplace templates", { error: errorMessage, stack: errorStack?.slice(0, 500) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "marketplace_publish")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  if (sessionUser.user.plan !== "premium") {
    return json({ error: "Publishing to the marketplace requires a Premium plan" }, 403, cors)
  }

  try {
    const body = (await request.json()) as Record<string, unknown>
    if (!body.id || !body.name) {
      return json({ error: "Missing required fields: id, name" }, 400, cors)
    }

    const now = Math.floor(Date.now() / 1000)
    const template = {
      id: body.id,
      name: body.name,
      description: (body.description as string) ?? "",
      category: (body.category as string) ?? "custom",
      icon: (body.icon as string) ?? null,
      initial_blocks: JSON.stringify((body.initialBlocks as string) ?? "[]"),
      pdf_defaults: body.pdfDefaults ? JSON.stringify(body.pdfDefaults) : null,
      style_defaults: body.styleDefaults ? JSON.stringify(body.styleDefaults) : null,
      preamble: (body.preamble as string) ?? null,
      tags: JSON.stringify((body.tags as string[]) ?? []),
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
      `INSERT INTO marketplace_templates (id, name, description, category, icon, initial_blocks, pdf_defaults, style_defaults, preamble, tags, featured, usage_count, upvotes, author_id, author_name, author_avatar, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      template.id, template.name, template.description, template.category,
      template.icon, template.initial_blocks, template.pdf_defaults,
      template.style_defaults, template.preamble, template.tags,
      template.featured, template.usage_count, template.upvotes,
      template.author_id, template.author_name, template.author_avatar,
      template.created_at, template.updated_at,
    ).run()

    return json({ template }, 201, cors)
  } catch (err) {
    logger.error("Failed to publish template", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

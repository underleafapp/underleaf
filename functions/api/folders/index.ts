import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import { readJsonBody, MAX_TITLE } from "../utils/limits"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  DATA_BUCKET: R2Bucket
}

const MAX_FOLDER_NAME = 100
const MAX_FOLDER_DEPTH = 5

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "folders-list")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    const folderRows = await env.DB.prepare(
      "SELECT id, name, parent_id, color, icon, created_at, updated_at FROM folders WHERE user_id = ? ORDER BY name COLLATE NOCASE ASC"
    ).bind(userId).all<{
      id: string
      name: string
      parent_id: string | null
      color: string | null
      icon: string | null
      created_at: number
      updated_at: number
    }>()

    // Get document counts per folder for this user
    const countRows = await env.DB.prepare(
      "SELECT folder_id, COUNT(*) as doc_count FROM drafts WHERE user_id = ? AND document_version = 2 AND trashed_at IS NULL AND folder_id IS NOT NULL GROUP BY folder_id"
    ).bind(userId).all<{ folder_id: string; doc_count: number }>()

    const docCountMap = new Map<string, number>()
    for (const row of countRows.results ?? []) {
      if (row.folder_id) {
        docCountMap.set(row.folder_id, row.doc_count)
      }
    }

    const folders = (folderRows.results ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      parentId: r.parent_id ?? null,
      color: r.color ?? null,
      icon: r.icon ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      docCount: docCountMap.get(r.id) ?? 0,
    }))

    return json({ folders }, 200, cors)
  } catch (err) {
    logger.error("Failed to list folders", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "folders-create")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, 10_000, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    const rawName = typeof body.name === "string" ? body.name.trim() : ""
    if (!rawName) {
      return json({ error: "Folder name is required" }, 400, cors)
    }
    if (rawName.length > MAX_FOLDER_NAME) {
      return json({ error: `Folder name exceeds ${MAX_FOLDER_NAME} characters` }, 400, cors)
    }

    const parentId = typeof body.parentId === "string" && body.parentId.trim()
      ? body.parentId.trim()
      : (typeof body.parent_id === "string" && body.parent_id.trim() ? body.parent_id.trim() : null)

    const color = typeof body.color === "string" && body.color.trim() ? body.color.trim() : null
    const icon = typeof body.icon === "string" && body.icon.trim() ? body.icon.trim() : null

    // If parentId is specified, verify ownership and depth constraint
    if (parentId) {
      let currentParentId: string | null = parentId
      let depth = 1
      const visited = new Set<string>()

      while (currentParentId) {
        if (visited.has(currentParentId)) {
          return json({ error: "Folder hierarchy contains a cycle" }, 400, cors)
        }
        visited.add(currentParentId)
        const parentRow: { id: string; parent_id: string | null; user_id: string } | null = await env.DB.prepare(
          "SELECT id, parent_id, user_id FROM folders WHERE id = ?"
        ).bind(currentParentId).first<{ id: string; parent_id: string | null; user_id: string }>()

        if (!parentRow || parentRow.user_id !== userId) {
          return json({ error: "Parent folder not found" }, 404, cors)
        }

        if (depth >= MAX_FOLDER_DEPTH) {
          return json({ error: `Maximum folder nesting depth of ${MAX_FOLDER_DEPTH} levels reached` }, 400, cors)
        }

        depth += 1
        currentParentId = parentRow.parent_id
      }
    }

    const id = crypto.randomUUID()
    const now = Date.now()

    await env.DB.prepare(
      "INSERT INTO folders (id, user_id, name, parent_id, color, icon, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, userId, rawName, parentId, color, icon, now, now).run()

    const folder = {
      id,
      name: rawName,
      parentId,
      color,
      icon,
      createdAt: now,
      updatedAt: now,
      docCount: 0,
    }

    return json({ folder }, 201, cors)
  } catch (err) {
    logger.error("Failed to create folder", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

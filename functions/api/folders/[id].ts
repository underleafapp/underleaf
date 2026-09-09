import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import { readJsonBody } from "../utils/limits"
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
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const folderId = params.id as string
  if (!folderId) return json({ error: "Missing folder id" }, 400, cors)

  try {
    const folder = await env.DB.prepare(
      "SELECT id, name, parent_id, color, icon, created_at, updated_at FROM folders WHERE id = ? AND user_id = ?"
    ).bind(folderId, userId).first<{
      id: string
      name: string
      parent_id: string | null
      color: string | null
      icon: string | null
      created_at: number
      updated_at: number
    }>()

    if (!folder) {
      return json({ error: "Folder not found" }, 404, cors)
    }

    const includeTrash = ["1", "true", "yes"].includes(new URL(request.url).searchParams.get("include_trash") ?? new URL(request.url).searchParams.get("includeTrash") ?? "")
    const drafts = await env.DB.prepare(
      `SELECT id, title, updated_at, node_count, version, folder_id, starred_at, trashed_at FROM drafts WHERE user_id = ? AND document_version = 2 AND folder_id = ?${includeTrash ? "" : " AND trashed_at IS NULL"} ORDER BY updated_at DESC`
    ).bind(userId, folderId).all<{
      id: string
      title: string
      updated_at: number
      node_count: number
      version: number
      folder_id: string | null
      starred_at: number | null
      trashed_at: number | null
    }>()

    const subfolders = await env.DB.prepare(
      "SELECT id, name, parent_id, color, icon, created_at, updated_at FROM folders WHERE user_id = ? AND parent_id = ? ORDER BY name COLLATE NOCASE ASC"
    ).bind(userId, folderId).all<{
      id: string
      name: string
      parent_id: string | null
      color: string | null
      icon: string | null
      created_at: number
      updated_at: number
    }>()

    return json({
      folder: {
        id: folder.id,
        name: folder.name,
        parentId: folder.parent_id,
        color: folder.color,
        icon: folder.icon,
        createdAt: folder.created_at,
        updatedAt: folder.updated_at,
        docCount: drafts.results?.length ?? 0,
      },
      drafts: (drafts.results ?? []).map(r => ({
        id: r.id,
        title: r.title,
        updatedAt: r.updated_at,
        nodeCount: r.node_count,
        version: r.version ?? 1,
        folderId: r.folder_id,
        starred: Boolean(r.starred_at),
        trashed: Boolean(r.trashed_at),
        starredAt: r.starred_at ?? null,
        trashedAt: r.trashed_at ?? null,
      })),
      subfolders: (subfolders.results ?? []).map(r => ({
        id: r.id,
        name: r.name,
        parentId: r.parent_id,
        color: r.color,
        icon: r.icon,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    }, 200, cors)
  } catch (err) {
    logger.error("Failed to get folder", { error: err, folderId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

/** Recursively gathers all descendant folder IDs for cycle detection and cascade delete */
async function getAllDescendantFolderIds(db: D1Database, userId: string, rootFolderId: string): Promise<Set<string>> {
  const descendants = new Set<string>()
  const seen = new Set<string>([rootFolderId])
  const queue = [rootFolderId]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    const children = await db.prepare(
      "SELECT id FROM folders WHERE user_id = ? AND parent_id = ?"
    ).bind(userId, currentId).all<{ id: string }>()

    for (const child of children.results ?? []) {
      if (!seen.has(child.id)) {
        seen.add(child.id)
        descendants.add(child.id)
        queue.push(child.id)
      }
    }
  }

  return descendants
}

/** Calculates subtree depth iteratively so corrupted data cannot overflow the worker stack. */
async function calculateSubtreeDepth(db: D1Database, userId: string, folderId: string): Promise<number> {
  let maxDepth = 1
  const seen = new Set<string>([folderId])
  const queue: Array<{ id: string; depth: number }> = [{ id: folderId, depth: 1 }]
  while (queue.length) {
    const current = queue.shift()!
    const children = await db.prepare("SELECT id FROM folders WHERE user_id = ? AND parent_id = ?")
      .bind(userId, current.id).all<{ id: string }>()
    for (const child of children.results ?? []) {
      if (seen.has(child.id)) throw new Error("Folder hierarchy contains a cycle")
      seen.add(child.id)
      const depth = current.depth + 1
      maxDepth = Math.max(maxDepth, depth)
      queue.push({ id: child.id, depth })
    }
  }
  return maxDepth
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "folders-update")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const folderId = params.id as string
  if (!folderId) return json({ error: "Missing folder id" }, 400, cors)

  try {
    const existing = await env.DB.prepare(
      "SELECT id, name, parent_id, color, icon FROM folders WHERE id = ? AND user_id = ?"
    ).bind(folderId, userId).first<{
      id: string
      name: string
      parent_id: string | null
      color: string | null
      icon: string | null
    }>()

    if (!existing) {
      return json({ error: "Folder not found" }, 404, cors)
    }

    const parsed = await readJsonBody<Record<string, unknown>>(request, 10_000, cors)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    const rawName = typeof body.name === "string" ? body.name.trim() : existing.name
    if (!rawName) {
      return json({ error: "Folder name cannot be empty" }, 400, cors)
    }
    if (rawName.length > MAX_FOLDER_NAME) {
      return json({ error: `Folder name exceeds ${MAX_FOLDER_NAME} characters` }, 400, cors)
    }

    const hasParentField = "parentId" in body || "parent_id" in body
    let newParentId: string | null = existing.parent_id
    if (hasParentField) {
      const rawParent = body.parentId !== undefined ? body.parentId : body.parent_id
      newParentId = typeof rawParent === "string" && rawParent.trim() ? rawParent.trim() : null
    }

    // Cycle detection & depth validation if parentId is changing
    if (hasParentField && newParentId !== existing.parent_id) {
      if (newParentId === folderId) {
        return json({ error: "Cannot move folder into itself" }, 400, cors)
      }

      if (newParentId !== null) {
        // 1. Verify target parent exists and belongs to user
        const targetParent = await env.DB.prepare(
          "SELECT id, parent_id, user_id FROM folders WHERE id = ?"
        ).bind(newParentId).first<{ id: string; parent_id: string | null; user_id: string }>()

        if (!targetParent || targetParent.user_id !== userId) {
          return json({ error: "Target parent folder not found" }, 404, cors)
        }

        // 2. Cycle prevention: verify target parent is NOT a descendant of the folder being moved
        const descendants = await getAllDescendantFolderIds(env.DB, userId, folderId)
        if (descendants.has(newParentId)) {
          return json({ error: "Cannot move folder into one of its subfolders (cycle detected)" }, 400, cors)
        }

        // 3. Max depth validation: target parent depth + subtree depth of moving folder <= MAX_FOLDER_DEPTH
        let parentAncestryDepth = 1
        let cur: string | null = targetParent.parent_id
        const visitedAncestors = new Set<string>([targetParent.id])
        while (cur) {
          if (visitedAncestors.has(cur)) {
            return json({ error: "Folder hierarchy contains a cycle" }, 400, cors)
          }
          visitedAncestors.add(cur)
          parentAncestryDepth += 1
          if (parentAncestryDepth > MAX_FOLDER_DEPTH) {
            return json({ error: `Moving this folder exceeds maximum nesting depth of ${MAX_FOLDER_DEPTH} levels` }, 400, cors)
          }
          const anc = await env.DB.prepare("SELECT parent_id FROM folders WHERE id = ?").bind(cur).first<{ parent_id: string | null }>()
          cur = anc?.parent_id ?? null
        }

        const subtreeDepth = await calculateSubtreeDepth(env.DB, userId, folderId)
        if (parentAncestryDepth + subtreeDepth > MAX_FOLDER_DEPTH) {
          return json({ error: `Moving this folder exceeds maximum nesting depth of ${MAX_FOLDER_DEPTH} levels` }, 400, cors)
        }
      }
    }

    const color = body.color !== undefined
      ? (typeof body.color === "string" && body.color.trim() ? body.color.trim() : null)
      : existing.color

    const icon = body.icon !== undefined
      ? (typeof body.icon === "string" && body.icon.trim() ? body.icon.trim() : null)
      : existing.icon

    const now = Date.now()

    await env.DB.prepare(
      "UPDATE folders SET name = ?, parent_id = ?, color = ?, icon = ?, updated_at = ? WHERE id = ? AND user_id = ?"
    ).bind(rawName, newParentId, color, icon, now, folderId, userId).run()

    return json({
      folder: {
        id: folderId,
        name: rawName,
        parentId: newParentId,
        color,
        icon,
        updatedAt: now,
      },
    }, 200, cors)
  } catch (err) {
    logger.error("Failed to update folder", { error: err, folderId })
    if (String(err).includes("folder_cycle") || String(err).includes("Folder hierarchy contains a cycle")) {
      return json({ error: "Cannot move folder into one of its subfolders (cycle detected)" }, 400, cors)
    }
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "folders-delete")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const folderId = params.id as string
  if (!folderId) return json({ error: "Missing folder id" }, 400, cors)

  try {
    const folder = await env.DB.prepare(
      "SELECT id, parent_id FROM folders WHERE id = ? AND user_id = ?"
    ).bind(folderId, userId).first<{ id: string; parent_id: string | null }>()

    if (!folder) {
      return json({ error: "Folder not found" }, 404, cors)
    }

    const url = new URL(request.url)
    const action = url.searchParams.get("action") || "move_to_root"

    if (action === "move_to_trash") {
      // This action historically performed an irreversible cascade delete,
      // despite its name. Folders have no trash state, so reject it rather
      // than silently destroying documents that callers expect to recover.
      return json({ error: "Folder trash is not supported; choose move_to_root or move_to_parent" }, 400, cors)
    }
    if (action !== "move_to_root" && action !== "move_to_parent") {
      return json({ error: "Invalid folder deletion action" }, 400, cors)
    }
    // Preserve documents by unlinking (root) or moving to parent folder
    const targetParentId = action === "move_to_parent" ? (folder.parent_id ?? null) : null

      // Keep the folder removal and both reparent operations atomic. A
      // failure must not strand only some drafts or child folders.
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE drafts SET folder_id = ? WHERE user_id = ? AND folder_id = ?",
      ).bind(targetParentId, userId, folderId),
      env.DB.prepare(
        "UPDATE folders SET parent_id = ? WHERE user_id = ? AND parent_id = ?",
      ).bind(targetParentId, userId, folderId),
      env.DB.prepare("DELETE FROM folders WHERE id = ? AND user_id = ?").bind(folderId, userId),
    ])

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete folder", { error: err, folderId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

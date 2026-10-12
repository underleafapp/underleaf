import type { DocumentListRequest, DocumentListResult } from "@underleaf/application-core/documents"
import { ApplicationServiceError } from "@underleaf/application-core/errors"
import { documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { CloudDocumentEnv } from "./cloud-repository"
import { r2Key } from "../utils/drafts"

interface DraftRow {
  id: string
  user_id: string
  title: string
  updated_at: number
  version: number
  document_version: number
  object_key: string | null
  starred_at: number | null
  trashed_at: number | null
}

interface ListCursor {
  userId: string
  profile: string
  query: string
  includeTrashed: boolean
  updatedAt: number
  id: string
}

function encodeCursor(cursor: ListCursor): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, ...cursor }))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

function decodeCursor(value: string): ListCursor | null {
  if (!value || value.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(value)) return null
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))))
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const row = parsed as Record<string, unknown>
    if (row.v !== 1 || typeof row.userId !== "string" || typeof row.profile !== "string"
      || typeof row.query !== "string" || typeof row.includeTrashed !== "boolean"
      || !Number.isSafeInteger(row.updatedAt) || (row.updatedAt as number) <= 0 || typeof row.id !== "string") return null
    return {
      userId: row.userId,
      profile: row.profile,
      query: row.query,
      includeTrashed: row.includeTrashed,
      updatedAt: row.updatedAt as number,
      id: row.id,
    }
  } catch {
    return null
  }
}

/** List only the caller's canonical cloud documents, with stable keyset pagination. */
export async function listCloudDocuments(
  env: CloudDocumentEnv,
  userId: string,
  request: DocumentListRequest,
): Promise<DocumentListResult> {
  if (request.scope.kind !== "cloud") {
    throw new ApplicationServiceError("WRONG_TARGET", "Cloud listing requires a cloud profile.")
  }
  if (request.scope.profile !== "personal") {
    throw new ApplicationServiceError("WRONG_TARGET", "The requested cloud profile is not available.")
  }
  const scope = request.scope
  const query = request.query?.trim() ?? ""
  const includeTrashed = request.includeTrashed ?? false
  const cursor = request.cursor ? decodeCursor(request.cursor) : null
  if (request.cursor && (!cursor || cursor.userId !== userId || cursor.profile !== scope.profile
    || cursor.query !== query || cursor.includeTrashed !== includeTrashed)) {
    throw new ApplicationServiceError("INVALID_INPUT", "The document list cursor is invalid for this query.")
  }

  const filters = ["user_id = ?", "document_version = 2"]
  const values: Array<string | number> = [userId]
  if (!includeTrashed) filters.push("trashed_at IS NULL")
  if (query) {
    filters.push("instr(lower(title), lower(?)) > 0")
    values.push(query)
  }
  if (cursor) {
    filters.push("(updated_at < ? OR (updated_at = ? AND id < ?))")
    values.push(cursor.updatedAt, cursor.updatedAt, cursor.id)
  }
  values.push(request.limit + 1)

  const rows = await env.DB.prepare(`SELECT id, user_id, title, updated_at, version, document_version,
      object_key, starred_at, trashed_at FROM drafts WHERE ${filters.join(" AND ")}
      ORDER BY updated_at DESC, id DESC LIMIT ?`).bind(...values).all<DraftRow>()
  const found = rows.results ?? []
  const hasMore = found.length > request.limit
  const page = found.slice(0, request.limit)
  const documents = await Promise.all(page.map(async (row) => {
    const target = { kind: "cloud" as const, profile: scope.profile, documentId: row.id }
    const object = await env.DATA_BUCKET.get(row.object_key || r2Key(userId, row.id))
    if (!object) throw new ApplicationServiceError("STORAGE_UNAVAILABLE", "An indexed document object is missing.", true)
    let raw: unknown
    try {
      raw = await object.json()
    } catch {
      throw new ApplicationServiceError("DOCUMENT_INVALID", "An indexed document object is not valid JSON.")
    }
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(raw)
    if (!parsed.success || parsed.data.id !== row.id || !Number.isSafeInteger(row.updated_at) || row.updated_at < 0) {
      throw new ApplicationServiceError("DOCUMENT_INVALID", "An indexed document failed V2 validation.")
    }
    return {
      target,
      title: parsed.data.title,
      updatedAt: new Date(row.updated_at).toISOString(),
      revision: await documentRevision(parsed.data),
      serverVersion: row.version,
      starred: row.starred_at !== null,
      trashed: row.trashed_at !== null,
    }
  }))
  const last = page[page.length - 1]
  return {
    documents,
    ...(hasMore && last ? { nextCursor: encodeCursor({
      userId,
      profile: scope.profile,
      query,
      includeTrashed,
      updatedAt: last.updated_at,
      id: last.id,
    }) } : {}),
    truncated: hasMore,
  }
}

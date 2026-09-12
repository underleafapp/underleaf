import { D1Repository } from "../utils/d1"

export interface SessionListQuery {
  userId: string
  limit: number
  offset: number
  draftId?: string
}

export interface SessionListItem {
  id: string
  title: string
  updatedAt: number
  draftId?: string
}

interface SessionListRow {
  id: string
  title: string | null
  updated_at: number
  draft_id: string | null
}

function parseSessionListRow(value: unknown): SessionListRow | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.id !== "string" || typeof row.updated_at !== "number" || !Number.isFinite(row.updated_at)) return null
  return {
    id: row.id,
    title: typeof row.title === "string" ? row.title : null,
    updated_at: row.updated_at,
    draft_id: typeof row.draft_id === "string" ? row.draft_id : null,
  }
}

const LIST_SESSIONS_QUERY = "SELECT id, conversation_title AS title, updated_at, draft_id FROM chat_sessions_v3 WHERE user_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"
const LIST_DRAFT_SESSIONS_QUERY = "SELECT id, conversation_title AS title, updated_at, draft_id FROM chat_sessions_v3 WHERE user_id = ? AND draft_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?"

/** Named sessions query and row-to-API mapping for the list endpoint. */
class SessionRepository extends D1Repository {
  async list(query: SessionListQuery): Promise<SessionListItem[]> {
    const statement = query.draftId
      ? { sql: LIST_DRAFT_SESSIONS_QUERY, bindings: [query.userId, query.draftId, query.limit, query.offset] }
      : { sql: LIST_SESSIONS_QUERY, bindings: [query.userId, query.limit, query.offset] }
    const rows = await this.listRows(statement)
    return rows.map((row) => ({
      id: row.id,
      title: row.title?.trim() || "Untitled Session",
      updatedAt: row.updated_at * 1000,
      ...(row.draft_id ? { draftId: row.draft_id } : {}),
    }))
  }

  private listRows(query: { sql: string; bindings: unknown[] }): Promise<SessionListRow[]> {
    return this.many(query, parseSessionListRow)
  }
}

export async function listSessions(db: D1Database, query: SessionListQuery): Promise<SessionListItem[]> {
  const repository = new SessionRepository(db)
  return repository.list(query)
}

export { parseSessionListRow }

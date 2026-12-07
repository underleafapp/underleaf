import { z } from "zod"

import { apiRequest } from "@/lib/api-client"
import { desktopApp } from "@/lib/desktop-app"
import { desktopPaths } from "@/features/desktop-editor/desktop-session"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "./schema"

const ACTOR_SCHEMA = z.object({ type: z.enum(["user", "agent", "unknown"]), name: z.string().optional() }).passthrough()
const VERSION_SCHEMA = z.object({
  version: z.number().int().positive(),
  createdAt: z.number(),
  actor: ACTOR_SCHEMA,
  summary: z.string(),
  label: z.string().optional(),
  fromVersion: z.number().int().positive(),
  versionCount: z.number().int().positive(),
}).passthrough()
const VERSION_LIST_SCHEMA = z.object({ currentVersion: z.number().int().nonnegative(), versions: z.array(VERSION_SCHEMA), nextCursor: z.string().optional() })
const VERSION_READ_SCHEMA = VERSION_SCHEMA.extend({ document: UNDERLEAF_DOCUMENT_SCHEMA })

/** A saved version's content; `data` is untrusted until parsed by restore-snapshot. */
export interface DocumentVersionSnapshot {
  id: string
  timestamp: number
  data: unknown
}

/** One row of the version history list. Saved versions load their content on demand. */
export interface VersionHistoryItem {
  id: string
  timestamp: number
  name: string
  author?: string
  detail?: string
  /** A checkpoint someone named, such as one made before a restore. */
  named?: boolean
  current?: boolean
  load(): Promise<DocumentVersionSnapshot>
}

function historyPath(documentId: string, rest: string): string {
  return `/api/drafts/${encodeURIComponent(documentId)}/${rest}`
}

/** In the desktop app the file's history is read by the app itself; elsewhere by the local server. */
function historyRequest(documentId: string, rest: string): Promise<unknown> {
  const editor = desktopApp()?.editor
  const path = desktopPaths.get(documentId)
  if (editor && path) {
    const version = /^versions\/(\d+)$/.exec(rest)
    if (version) return editor.version(path, Number(version[1]))
    const list = /^versions\?(.*)$/.exec(rest)
    if (list) {
      const query = new URLSearchParams(list[1])
      return editor.versions(path, query.get("before") ?? undefined, Number(query.get("limit") ?? 50))
    }
  }
  return apiRequest<unknown>(historyPath(documentId, rest))
}

function authorOf(actor: z.infer<typeof ACTOR_SCHEMA>): string | undefined {
  if (actor.type === "agent") return actor.name ? `${actor.name} (agent)` : "Agent"
  if (actor.type === "user") return actor.name ?? "You"
  return undefined
}

function versionItem(documentId: string, entry: z.infer<typeof VERSION_SCHEMA>, currentVersion: number): VersionHistoryItem {
  let loaded: Promise<DocumentVersionSnapshot> | undefined
  return {
    id: `v${entry.version}`,
    timestamp: entry.createdAt,
    name: entry.summary,
    author: authorOf(entry.actor),
    ...(entry.label ? { named: true } : {}),
    detail: entry.versionCount > 1 ? `Versions ${entry.fromVersion}–${entry.version}` : `Version ${entry.version}`,
    ...(entry.version === currentVersion ? { current: true } : {}),
    load: () => loaded ??= historyRequest(documentId, `versions/${entry.version}`).then((body) => {
      const { document } = VERSION_READ_SCHEMA.parse(body)
      return {
        id: `v${entry.version}`,
        timestamp: entry.createdAt,
        data: { content: document.content, title: document.title, publishing: document.publishing, variables: document.variables },
      }
    }),
  }
}

export interface VersionHistoryPage {
  items: VersionHistoryItem[]
  nextCursor?: string
}

/**
 * The file's history, kept beside it in `.<name>.history/` by the local
 * editor, the CLI and the MCP server. Every save is a version, and named
 * checkpoints appear as labelled versions.
 */
export async function loadVersionHistory(documentId: string, cursor?: string): Promise<VersionHistoryPage> {
  const query = new URLSearchParams({ limit: "50", ...(cursor ? { before: cursor } : {}) })
  const page = VERSION_LIST_SCHEMA.parse(await historyRequest(documentId, `versions?${query}`))
  const items = page.versions.map((entry) => versionItem(documentId, entry, page.currentVersion))
  return { items, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) }
}

/** Record the file as it is now as a labelled version. Resolves false when it could not be written. */
export async function saveCheckpoint(documentId: string, label: string): Promise<boolean> {
  try {
    const editor = desktopApp()?.editor
    const path = desktopPaths.get(documentId)
    if (editor && path) {
      await editor.checkpoint(path, label)
      return true
    }
    await apiRequest<unknown>(historyPath(documentId, "snapshots"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label }),
      skipBody: true,
    })
    return true
  } catch {
    return false
  }
}

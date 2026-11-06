import { z } from "zod"

import { apiRequest } from "@/lib/api-client"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "./schema"
import { loadDocumentSnapshots } from "./storage"
import type { DocumentVersionSnapshot } from "./snapshot-repository"

const ACTOR_SCHEMA = z.object({ type: z.enum(["user", "agent", "unknown"]), name: z.string().optional() }).passthrough()
const VERSION_SCHEMA = z.object({
  version: z.number().int().positive(),
  createdAt: z.number(),
  actor: ACTOR_SCHEMA,
  summary: z.string(),
  fromVersion: z.number().int().positive(),
  versionCount: z.number().int().positive(),
}).passthrough()
const VERSION_LIST_SCHEMA = z.object({ currentVersion: z.number().int().nonnegative(), versions: z.array(VERSION_SCHEMA), nextCursor: z.string().optional() })
const VERSION_READ_SCHEMA = VERSION_SCHEMA.extend({ document: UNDERLEAF_DOCUMENT_SCHEMA })

/** One row of the version history list. Saved versions load their content on demand. */
export interface VersionHistoryItem {
  id: string
  kind: "version" | "checkpoint"
  timestamp: number
  name: string
  author?: string
  detail?: string
  current?: boolean
  load(): Promise<DocumentVersionSnapshot>
}

function authorOf(actor: z.infer<typeof ACTOR_SCHEMA>): string | undefined {
  if (actor.type === "agent") return actor.name ? `${actor.name} (agent)` : "Agent"
  if (actor.type === "user") return actor.name ?? "You"
  return undefined
}

function versionItem(draftId: string, entry: z.infer<typeof VERSION_SCHEMA>, currentVersion: number): VersionHistoryItem {
  const route = `/api/drafts/${encodeURIComponent(draftId)}/versions/${entry.version}`
  let loaded: Promise<DocumentVersionSnapshot> | undefined
  return {
    id: `v${entry.version}`,
    kind: "version",
    timestamp: entry.createdAt,
    name: entry.summary,
    author: authorOf(entry.actor),
    detail: entry.versionCount > 1 ? `Versions ${entry.fromVersion}–${entry.version}` : `Version ${entry.version}`,
    ...(entry.version === currentVersion ? { current: true } : {}),
    load: () => loaded ??= apiRequest<unknown>(route).then((body) => {
      const { document } = VERSION_READ_SCHEMA.parse(body)
      return {
        id: `v${entry.version}`,
        draftId,
        timestamp: entry.createdAt,
        title: document.title,
        nodeCount: document.content.length,
        type: "auto_save",
        label: `Version ${entry.version}`,
        data: { content: document.content, title: document.title, publishing: document.publishing, variables: document.variables },
      }
    }),
  }
}

function checkpointItem(snapshot: DocumentVersionSnapshot): VersionHistoryItem {
  return {
    id: snapshot.id,
    kind: "checkpoint",
    timestamp: snapshot.timestamp,
    name: snapshot.label || "Saved checkpoint",
    detail: "Checkpoint",
    load: async () => snapshot,
  }
}

export interface VersionHistoryPage {
  items: VersionHistoryItem[]
  nextCursor?: string
}

/**
 * Every save is a version on the server, including live co-editing and agent
 * writes. Named checkpoints are listed alongside them. Older automatic
 * snapshots duplicate saved versions, so only named ones are shown.
 */
export async function loadVersionHistory(draftId: string, cursor?: string): Promise<VersionHistoryPage> {
  const query = new URLSearchParams({ limit: "50", ...(cursor ? { before: cursor } : {}) })
  const [page, snapshots] = await Promise.all([
    apiRequest<unknown>(`/api/drafts/${encodeURIComponent(draftId)}/versions?${query}`).then((body) => VERSION_LIST_SCHEMA.parse(body)),
    loadDocumentSnapshots(draftId),
  ])
  const versions = page.versions.map((entry) => versionItem(draftId, entry, page.currentVersion))
  // Place each checkpoint on the page whose time span holds it.
  const newest = cursor ? versions[0]?.timestamp ?? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY
  const oldest = page.nextCursor ? versions[versions.length - 1]?.timestamp ?? 0 : Number.NEGATIVE_INFINITY
  const checkpoints = snapshots
    .filter((snapshot) => snapshot.type === "manual_save" && snapshot.timestamp <= newest && snapshot.timestamp > oldest)
    .map(checkpointItem)
  const items = [...versions, ...checkpoints].sort((a, b) => b.timestamp - a.timestamp)
  return { items, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) }
}

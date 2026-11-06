import type { IncomingMessage, ServerResponse } from "node:http"
import { readBoundedFile } from "../files/io"
import { listLocalVersions, readLocalVersion, recordLocalVersion, type LocalVersionEntry } from "../history/local-store"
import type { LocalFileRoom } from "./file-room"

const HISTORY_PATH = /^\/api\/drafts\/([^/]+)\/(versions|snapshots)(?:\/(\d+))?$/

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
  response.end(JSON.stringify(value))
}

/** The editor's version list reads the cloud shape; local versions are mapped onto it. */
function asEditorVersion(entry: LocalVersionEntry) {
  return {
    version: entry.version,
    createdAt: Date.parse(entry.createdAt),
    actor: { type: entry.author.type === "person" ? "user" : entry.author.type, ...(entry.author.name ? { name: entry.author.name } : {}) },
    summary: entry.label ?? entry.summary,
    fromVersion: entry.version,
    versionCount: 1,
  }
}

/**
 * Version history for the local editor, served from the file's own
 * `.<name>.history/` (the same history the CLI and MCP use). Returns false
 * for paths it doesn't own.
 */
export async function handleLocalHistory(request: IncomingMessage, response: ServerResponse, url: URL, rooms: Iterable<LocalFileRoom>, allowWrite: boolean): Promise<boolean> {
  const match = HISTORY_PATH.exec(url.pathname)
  if (!match) return false
  const [, documentId, kind, version] = match
  let room: LocalFileRoom | undefined
  for (const candidate of rooms) if ((await candidate.room.currentDocument()).id === decodeURIComponent(documentId!)) room = candidate
  if (!room) { json(response, 404, { error: "This document is not open in the local editor." }); return true }
  const method = request.method ?? "GET"

  if (kind === "snapshots") {
    if (method === "GET") { json(response, 200, { snapshots: [] }); return true }
    if (method !== "POST" || !allowWrite) { json(response, 403, { error: "Forbidden" }); return true }
    // A named checkpoint (e.g. before a restore): write what the editor has, then label it.
    let label = "Checkpoint"
    try {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk as Buffer)
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { label?: unknown }
      if (typeof body.label === "string" && body.label.trim()) label = body.label.trim().slice(0, 200)
    } catch { /* keep the default label */ }
    await room.flush()
    await recordLocalVersion(room.path, { bytes: await readBoundedFile(room.path), author: { type: "person", name: "Editor" }, summary: label, label })
    response.writeHead(204).end()
    return true
  }

  if (method !== "GET") { json(response, 405, { error: "Method not allowed" }); return true }
  if (version) {
    const { entry, document } = await readLocalVersion(room.path, Number(version))
    json(response, 200, { ...asEditorVersion(entry), document })
    return true
  }
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50) || 50, 1), 100)
  const before = Number(url.searchParams.get("before") ?? Number.POSITIVE_INFINITY)
  const all = await listLocalVersions(room.path)
  const page = all.filter((entry) => entry.version < before).slice(0, limit)
  const last = page[page.length - 1]
  const more = last !== undefined && all.some((entry) => entry.version < last.version)
  json(response, 200, { currentVersion: all[0]?.version ?? 0, versions: page.map(asEditorVersion), ...(more ? { nextCursor: String(last.version) } : {}) })
  return true
}

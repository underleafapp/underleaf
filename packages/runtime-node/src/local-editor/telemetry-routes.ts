import type { IncomingMessage, ServerResponse } from "node:http"
import { setTelemetryEnabled, telemetryStatus } from "../telemetry/settings"

const MAX_BODY_BYTES = 1024

function send(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(body) })
  response.end(body)
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) throw new Error("too large")
    chunks.push(chunk as Buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

/**
 * The usage-analytics choice for the Settings window: `GET` reads it, `PUT
 * {enabled}` changes it (the same file `underleaf telemetry on|off` writes).
 * `locked` is true when DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI decide it.
 */
export async function handleLocalTelemetry(request: IncomingMessage, response: ServerResponse, url: URL, directory: string | undefined, sameOrigin: boolean): Promise<boolean> {
  if (url.pathname !== "/api/local/telemetry") return false
  if (!directory) { send(response, 404, { error: "Not found" }); return true }
  const method = request.method ?? "GET"
  try {
    if (method === "GET") {
      const status = await telemetryStatus(directory)
      send(response, 200, { enabled: status.enabled, locked: status.source === "environment" })
      return true
    }
    if (method === "PUT") {
      if (!sameOrigin) { send(response, 403, { error: "Forbidden" }); return true }
      const body = await readBody(request) as { enabled?: unknown }
      if (typeof body?.enabled !== "boolean") { send(response, 400, { error: "Expected {enabled: boolean}" }); return true }
      const status = await setTelemetryEnabled(directory, body.enabled)
      send(response, 200, { enabled: status.enabled, locked: status.source === "environment" })
      return true
    }
    send(response, 405, { error: "Method not allowed" })
  } catch {
    send(response, 400, { error: "Could not read or save the analytics setting" })
  }
  return true
}

import type { IncomingMessage, ServerResponse } from "node:http"
import { LOCAL_AGENT_RUN_REQUEST_SCHEMA, LOCAL_AGENT_SETUP_REQUEST_SCHEMA, type LocalAgentEvent, type LocalAgentSetupEvent } from "@underleaf/contracts/agent/local-agent"
import type { LocalAgentHost } from "../agent-host/host"
import type { LocalFileRoom } from "./file-room"

const MAX_REQUEST_BYTES = 64 * 1024
const AGENTS_PATH = "/api/local-agent"
const RUNS_PATH = "/api/local-agent/runs"
const SETUP_PATH = "/api/local-agent/setup"

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
  response.end(JSON.stringify(value))
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength
    if (size > MAX_REQUEST_BYTES) return undefined
    chunks.push(chunk as Buffer)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { return undefined }
}

/**
 * The editor's agent panel: `GET /api/local-agent` lists the agents found on
 * this computer, and `POST /api/local-agent/runs` runs one turn on an open
 * file, answering with its events as NDJSON until the run ends. Closing the
 * request stops the agent. One run per file at a time. Returns false for
 * paths it doesn't own.
 */
export function createLocalAgentRoutes(host: LocalAgentHost | undefined) {
  const running = new Set<string>()
  // Installs and sign-ins in progress, by agent and action: a second request for the same one is refused.
  const settingUp = new Set<string>()
  const controllers = new Set<AbortController>()

  const handle = async (request: IncomingMessage, response: ServerResponse, url: URL, rooms: ReadonlyMap<string, LocalFileRoom>, sameOrigin: boolean): Promise<boolean> => {
    if (url.pathname !== AGENTS_PATH && url.pathname !== RUNS_PATH && url.pathname !== SETUP_PATH) return false
    const method = request.method ?? "GET"
    if (url.pathname === AGENTS_PATH) {
      if (method !== "GET") { json(response, 405, { error: "Method not allowed" }); return true }
      json(response, 200, { enabled: host !== undefined, agents: host ? await host.list() : [] })
      return true
    }
    if (method !== "POST") { json(response, 405, { error: "Method not allowed" }); return true }
    if (url.pathname === SETUP_PATH) {
      // Installing software and opening a sign-in: only pages this server served may ask.
      if (!sameOrigin) { json(response, 403, { error: "Forbidden" }); return true }
      if (!host) { json(response, 404, { error: "Agents can't be set up from this editor. Open the file with `underleaf open`." }); return true }
      if (!String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) { json(response, 415, { error: "Send JSON." }); return true }
      const setup = LOCAL_AGENT_SETUP_REQUEST_SCHEMA.safeParse(await readJson(request))
      if (!setup.success) { json(response, 400, { error: setup.error.issues[0]?.message ?? "Invalid request" }); return true }
      const key = `${setup.data.agent}:${setup.data.action}`
      if (settingUp.has(key)) { json(response, 409, { error: "That is already in progress." }); return true }
      settingUp.add(key)
      const controller = new AbortController()
      controllers.add(controller)
      try {
        response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
        response.flushHeaders()
        response.on("close", () => controller.abort())
        const write = (event: LocalAgentSetupEvent) => { if (!response.writableEnded) response.write(`${JSON.stringify(event)}\n`) }
        await host.setup(setup.data, write, controller.signal)
        response.end()
      } finally {
        settingUp.delete(key)
        controllers.delete(controller)
      }
      return true
    }
    // Starting a program on this computer: only pages this server served may ask.
    if (!sameOrigin) { json(response, 403, { error: "Forbidden" }); return true }
    if (!host) { json(response, 404, { error: "Agents can't be started from this editor. Open the file with `underleaf open`." }); return true }
    if (!String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) { json(response, 415, { error: "Send JSON." }); return true }
    const parsed = LOCAL_AGENT_RUN_REQUEST_SCHEMA.safeParse(await readJson(request))
    if (!parsed.success) { json(response, 400, { error: parsed.error.issues[0]?.message ?? "Invalid request" }); return true }
    const { sessionId, ...run } = parsed.data
    const room = rooms.get(sessionId)
    if (!room) { json(response, 404, { error: "This editor session has ended. Run `underleaf open` again." }); return true }
    if (running.has(room.path)) { json(response, 409, { error: "An agent is already working on this document." }); return true }

    running.add(room.path)
    const controller = new AbortController()
    controllers.add(controller)
    try {
      // The agent reads the file, so it must hold everything typed so far.
      await room.flush()
      response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
      response.flushHeaders()
      response.on("close", () => controller.abort())
      const write = (event: LocalAgentEvent) => { if (!response.writableEnded) response.write(`${JSON.stringify(event)}\n`) }
      await host.run({ ...run, file: room.path }, write, controller.signal)
      response.end()
    } finally {
      running.delete(room.path)
      controllers.delete(controller)
    }
    return true
  }

  return {
    handle,
    /** Stop every running agent, e.g. when the editor server closes. */
    stopAll() { for (const controller of controllers) controller.abort() },
  }
}

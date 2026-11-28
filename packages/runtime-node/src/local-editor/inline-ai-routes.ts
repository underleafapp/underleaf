import type { IncomingMessage, ServerResponse } from "node:http"
import { AgentUnavailableError, type LocalAgentHost } from "../agent-host/host"
import { INLINE_AI_REQUEST_SCHEMA, INLINE_AI_TEXT_MAX, InlineAiError, runInlineAi } from "../agent-host/inline-ai"

const MAX_REQUEST_BYTES = 2 * INLINE_AI_TEXT_MAX + 4096

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
  response.end(JSON.stringify(value))
}

/**
 * `POST /api/inline-ai`: the editor's per-block and per-selection AI, answered
 * by Claude Code or Codex on this computer. Same request and response as the
 * old hosted endpoint, plus an optional `agent`. Closing the request stops
 * the agent.
 */
export async function handleInlineAi(request: IncomingMessage, response: ServerResponse, url: URL, agents: LocalAgentHost | undefined, sameOrigin: boolean): Promise<boolean> {
  if (url.pathname !== "/api/inline-ai") return false
  if (request.method !== "POST") { json(response, 405, { error: "Method not allowed" }); return true }
  if (!sameOrigin) { json(response, 403, { error: "Forbidden" }); return true }
  if (!agents) { json(response, 503, { error: "AI is available when the file is opened with `underleaf open`." }); return true }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength
    if (size > MAX_REQUEST_BYTES) { json(response, 413, { error: `Text exceeds ${INLINE_AI_TEXT_MAX.toLocaleString("en-US")} characters.` }); return true }
    chunks.push(chunk as Buffer)
  }
  let raw: unknown
  try { raw = JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { raw = undefined }
  const parsed = INLINE_AI_REQUEST_SCHEMA.safeParse(raw)
  if (!parsed.success) { json(response, 400, { error: "Invalid inline AI request." }); return true }

  const controller = new AbortController()
  response.on("close", () => { if (!response.writableEnded) controller.abort() })
  const { agent } = parsed.data
  try {
    const answer = await runInlineAi(parsed.data, (prompt, signal) => agents.complete({ prompt, ...(agent ? { agent } : {}) }, signal), controller.signal)
    json(response, 200, answer)
  } catch (error) {
    if (controller.signal.aborted) return true
    const status = error instanceof InlineAiError ? error.status : error instanceof AgentUnavailableError ? 503 : 502
    json(response, status, { error: error instanceof Error ? error.message : "AI request failed" })
  }
  return true
}

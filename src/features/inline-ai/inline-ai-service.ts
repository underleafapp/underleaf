import { getApiCredentials, getApiUrl } from "@/lib/api-url"
import { desktopInlineAi } from "@/features/inline-ai/desktop-inline-ai"
import { requireApp } from "@/features/browser-editor/app-required"

export type InlineAiContext = "text" | "code" | "math" | "table" | "chart" | "mermaid" | string
export type InlineAiAction = "rewrite" | "grammar" | "summarize" | "formal" | "optimize" | "simplify" | "comment" | "decomment" | "custom" | string

export interface InlineAiRequest {
  text: string
  action: InlineAiAction
  context: InlineAiContext
  prompt?: string
}

export interface InlineAiResponse {
  result?: string
  data?: Record<string, unknown>
}

export interface InlineAiService {
  /** `signal` stops the question, and the agent answering it, when aborted. */
  run: (request: InlineAiRequest, signal?: AbortSignal) => Promise<InlineAiResponse>
}

function asResponse(value: unknown): InlineAiResponse {
  if (!value || typeof value !== "object") return {}
  const body = value as Record<string, unknown>
  return {
    ...(typeof body.result === "string" ? { result: body.result } : {}),
    ...(body.data && typeof body.data === "object" && !Array.isArray(body.data)
      ? { data: body.data as Record<string, unknown> }
      : {}),
  }
}

function asError(value: unknown): { error?: string; detail?: string } {
  if (!value || typeof value !== "object") return {}
  const body = value as Record<string, unknown>
  return {
    ...(typeof body.error === "string" ? { error: body.error } : {}),
    ...(typeof body.detail === "string" ? { detail: body.detail } : {}),
  }
}

/** The agent picked in the Agent panel, which also answers inline AI. */
function chosenAgent(): "claude" | "codex" | "antigravity" | "opencode" | undefined {
  try {
    const stored = window.localStorage.getItem("underleaf:local-agent")
    return stored === "claude" || stored === "codex" || stored === "antigravity" || stored === "opencode" ? stored : undefined
  } catch {
    return undefined
  }
}

/** The transport boundary for all inline-AI contexts, answered by Claude or Codex through the local server. */
export function createInlineAiService({
  fetchImpl,
  endpoint = getApiUrl("/api/inline-ai"),
}: {
  fetchImpl?: typeof fetch
  endpoint?: string
} = {}): InlineAiService {
  return {
    async run(request, signal) {
      const local = desktopInlineAi({ text: request.text, action: request.action, context: request.context, ...(request.prompt ? { prompt: request.prompt } : {}), ...(chosenAgent() ? { agent: chosenAgent() } : {}) }, signal)
      if (local) return asResponse(await local)
      requireApp("inline_ai")
      const requestFetch = fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
      const response = await requestFetch(endpoint, {
        method: "POST",
        credentials: getApiCredentials(),
        ...(signal ? { signal } : {}),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: request.text,
          action: request.action,
          context: request.context,
          ...(request.prompt ? { prompt: request.prompt } : {}),
          ...(chosenAgent() ? { agent: chosenAgent() } : {}),
        }),
      })
      if (!response.ok) {
        const body = asError(await response.json().catch(() => ({})))
        const message = body.error || "AI request failed"
        throw new Error(body.detail ? `${message}: ${body.detail}` : message)
      }
      return asResponse(await response.json())
    },
  }
}

export const inlineAiService = createInlineAiService()

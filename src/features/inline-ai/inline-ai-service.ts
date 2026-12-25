import { desktopInlineAi } from "@/features/inline-ai/desktop-inline-ai"
import { requireApp } from "@/features/browser-editor/app-required"
import { pickedAgent } from "@/features/local-agent/agent-picks"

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

/** All inline-AI contexts, answered by the app's one-shot agent run. */
export const inlineAiService = {
  /** `signal` stops the question, and the agent answering it, when aborted. */
  async run(request: InlineAiRequest, signal?: AbortSignal): Promise<InlineAiResponse> {
    const agent = pickedAgent()
    const local = desktopInlineAi({ text: request.text, action: request.action, context: request.context, ...(request.prompt ? { prompt: request.prompt } : {}), ...(agent ? { agent } : {}) }, signal)
    if (local) return asResponse(await local)
    requireApp("inline_ai")
    throw new Error("AI request failed")
  },
}

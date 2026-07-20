import { generateText } from "ai"
import { createOpenAI } from "@ai-sdk/openai"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import type { Logger } from "./utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  GROQ_API_KEY: string
  GEMINI_API_KEY?: string
}

const SYSTEM_PROMPTS: Record<string, string> = {
  rewrite: "Rewrite the following text to improve clarity, flow, and structure. Keep the same meaning and approximate length. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
  grammar: "Fix all grammar, spelling, punctuation, and syntax errors in the following text. Preserve the original meaning, tone, and style. Return ONLY the corrected text without any explanation, prefixes, or labels.",
  summarize: "Summarize the following text concisely while preserving all key information and main points. Return ONLY the summary without any explanation, prefixes, or labels.",
  formal: "Rewrite the following text in a formal academic style using appropriate vocabulary, precise language, and professional tone. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const cors = getCorsHeaders(context.request.headers.get("Origin"))

  if (context.request.method === "OPTIONS") {
    return new Response(null, { headers: cors })
  }

  if (context.request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const ip = context.request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(context.env.AGENT_SESSIONS, ip, 30, 60, "inline-ai")
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many requests", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  try {
    const { text, action } = await context.request.json() as { text?: string; action?: string }

    if (!text || !text.trim()) {
      return new Response(JSON.stringify({ error: "Text is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (!action || !SYSTEM_PROMPTS[action]) {
      return new Response(JSON.stringify({ error: "Invalid action. Must be one of: rewrite, grammar, summarize, formal" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: context.env.GROQ_API_KEY,
    })

    const model = groq.chat("llama-3.3-70b-versatile")

    const result = await generateText({
      model,
      system: SYSTEM_PROMPTS[action],
      prompt: text,
      temperature: 0.3,
      maxTokens: 4000,
    })

    return new Response(JSON.stringify({ result: result.text.trim() }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: any) {
    logger.error("Inline AI request failed", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "AI request failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

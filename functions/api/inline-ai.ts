import OpenAI from "openai"
import { GoogleGenAI } from "@google/genai"
import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import { readJsonBody, MAX_AI_TEXT } from "./utils/limits"
import type { Logger } from "./utils/logger"

interface Env {
  GROQ_API_KEY?: string
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  DB: D1Database
}

const SYSTEM_PROMPTS: Record<string, string> = {
  rewrite: "Rewrite the following text to improve clarity, flow, and structure. Keep the same meaning and approximate length. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
  grammar: "Fix all grammar, spelling, punctuation, and syntax errors in the following text. Preserve the original meaning, tone, and style. Return ONLY the corrected text without any explanation, prefixes, or labels.",
  summarize: "Summarize the following text concisely while preserving all key information and main points. Return ONLY the summary without any explanation, prefixes, or labels.",
  formal: "Rewrite the following text in a formal academic style using appropriate vocabulary, precise language, and professional tone. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
  custom: "",
}

const CONTEXT_INSTRUCTIONS: Record<string, string> = {
  code: "The content is source code. Respond with ONLY the raw code — no markdown fences, no explanations, no backticks, no labels.",
  math: "The content is a math equation. Respond with ONLY a valid Typst math expression — no $ or $$ delimiters, no LaTeX backslash commands (e.g. \\frac, \\sqrt, \\sum, \\begin{}), no markdown code fences, no explanations, prefixes, or labels.",
  text: "",
}

const MATH_LABEL_PREFIX = /^(?:typst|result|equation|math|answer|solution)\s*:\s*/i

export function sanitizeMathResult(raw: string): string {
  let out = raw.trim()

  const fence = out.match(/^```[^\n]*\n([\s\S]*?)\n?```$/)
  if (fence) {
    out = fence[1].trim()
  } else if (out.startsWith("```") && out.endsWith("```")) {
    out = out.slice(3, -3).trim()
  }

  out = out.replace(MATH_LABEL_PREFIX, "").trim()

  const countOf = (s: string, sub: string) => {
    let count = 0
    let i = 0
    while ((i = s.indexOf(sub, i)) !== -1) {
      count++
      i += sub.length
    }
    return count
  }

  if (out.startsWith("$$") && out.endsWith("$$") && countOf(out, "$") === 4) {
    out = out.slice(2, -2).trim()
  } else if (out.startsWith("$") && out.endsWith("$") && countOf(out, "$") === 2) {
    out = out.slice(1, -1).trim()
  } else if (out.startsWith("\\[") && out.endsWith("\\]") && countOf(out, "\\[") === 1 && countOf(out, "\\]") === 1) {
    out = out.slice(2, -2).trim()
  } else if (out.startsWith("\\(") && out.endsWith("\\)") && countOf(out, "\\(") === 1 && countOf(out, "\\)") === 1) {
    out = out.slice(2, -2).trim()
  }

  return out.replace(MATH_LABEL_PREFIX, "").trim()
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

  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const rateKey = sessionUser.user.id || context.request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(context.env.DB, rateKey, 30, 60, "inline-ai")
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many requests", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  try {
    const parsed = await readJsonBody<{
      text?: string
      action?: string
      prompt?: string
      context?: string
    }>(context.request, 128 * 1024)
    if (!parsed.ok) return parsed.response
    const { text, action, prompt: customPrompt, context: ctx } = parsed.body

    if ((text?.length ?? 0) > MAX_AI_TEXT || (customPrompt?.length ?? 0) > MAX_AI_TEXT) {
      return new Response(JSON.stringify({ error: `Text exceeds ${MAX_AI_TEXT.toLocaleString()} character limit` }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (!action || !(action in SYSTEM_PROMPTS)) {
      return new Response(JSON.stringify({ error: "Invalid action. Must be one of: rewrite, grammar, summarize, formal, custom" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (action !== "custom" && (!text || !text.trim())) {
      return new Response(JSON.stringify({ error: "Text is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (action === "custom" && !customPrompt?.trim() && !text?.trim()) {
      return new Response(JSON.stringify({ error: "Describe what you want" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const ctxInstruction = CONTEXT_INSTRUCTIONS[ctx || "text"] || ""
    let systemPrompt: string
    if (action === "custom" && customPrompt) {
      systemPrompt = text?.trim() ? `${customPrompt}\n\n${ctxInstruction}` : ctxInstruction
    } else {
      systemPrompt = [SYSTEM_PROMPTS[action], ctxInstruction].filter(Boolean).join("\n\n")
    }

    const userContent = text?.trim() || customPrompt?.trim() || ""

    let resultText: string

    if (context.env.GROQ_API_KEY) {
      const groq = new OpenAI({
        baseURL: "https://api.groq.com/openai/v1",
        apiKey: context.env.GROQ_API_KEY,
      })
      const completion = await groq.chat.completions.create({
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        temperature: 0.3,
        max_tokens: 4000,
      })
      resultText = completion.choices[0]?.message?.content?.trim() || ""
    } else {
      const geminiKey = context.env.GEMINI_API_KEY ||
        (typeof context.env.GEMINI_API_KEYS === "string" ? context.env.GEMINI_API_KEYS.split(",")[0]?.trim() : undefined)

      if (!geminiKey) {
        return new Response(JSON.stringify({ error: "No AI service configured" }), {
          status: 503,
          headers: { "Content-Type": "application/json", ...cors },
        })
      }

      const ai = new GoogleGenAI({ apiKey: geminiKey })
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: userContent,
        config: { systemInstruction: systemPrompt, maxOutputTokens: 4000 },
      })
      resultText = response.text?.trim() || ""
    }

    if (ctx === "math" && resultText) {
      resultText = sanitizeMathResult(resultText)
    }

    return new Response(JSON.stringify({ result: resultText }), {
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

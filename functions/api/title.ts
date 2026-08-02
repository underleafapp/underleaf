import OpenAI from "openai"
import { GoogleGenAI } from "@google/genai"
import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import type { Logger } from "./utils/logger"

interface Env {
  GROQ_API_KEY?: string
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
  DB: D1Database
}

const MAX_SNIPPETS = 5
const MAX_SNIPPET_CHARS = 400
const MAX_TITLE_CHARS = 80
const GROQ_MODEL = "llama-3.3-70b-versatile"
const GEMINI_MODEL = "gemini-3.5-flash-lite"
const OPENAI_MODEL = "gpt-5.4-nano"
const GENERIC_TITLE_PATTERN = /^(document|assignment|report|lab report|research paper|thesis|resume|untitled|untitled document|my document|paper|essay|project|note|article|draft|document \d+)$/i

const SYSTEM_PROMPT = `You are a document title generator for an academic document editor.

Given excerpts from the start of a document (text sections and image descriptions), generate a concise, professional document title of 2-6 words that accurately reflects the content.

Rules:
- Return ONLY the title itself. Never output anything else: no quotes, no labels like "Title:", no trailing punctuation, no explanations, no commentary, no markdown.
- NEVER refuse or apologize. Never write sentences like "I couldn't generate a title" or "Here is a title for you". Even if the excerpts seem insufficient, always produce a title — pick the most representative phrase from the excerpts.
- Prefer the most specific topic over a generic category.
- If the excerpts already contain a clear title, keep or closely adapt it.`

const USER_PROMPT_TEMPLATE = (userPrompt: string) => `Here are excerpts from the start of the document:\n\n${userPrompt}`

async function generateWithGroq(apiKey: string, userPrompt: string): Promise<string> {
  const groq = new OpenAI({
    baseURL: "https://api.groq.com/openai/v1",
    apiKey,
  })
  const completion = await groq.chat.completions.create({
    model: GROQ_MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: USER_PROMPT_TEMPLATE(userPrompt) },
    ],
    temperature: 0.3,
    max_tokens: 40,
  })
  return completion.choices[0]?.message?.content?.trim() || ""
}

async function generateWithGemini(apiKey: string, userPrompt: string): Promise<string> {
  const ai = new GoogleGenAI({ apiKey })
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: USER_PROMPT_TEMPLATE(userPrompt),
    config: { systemInstruction: SYSTEM_PROMPT, maxOutputTokens: 40 },
  })
  return response.text?.trim() || ""
}

async function generateWithOpenAI(apiKey: string, userPrompt: string): Promise<string> {
  const openai = new OpenAI({ apiKey })
  const completion = await openai.chat.completions.create({
    model: OPENAI_MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: USER_PROMPT_TEMPLATE(userPrompt) },
    ],
    temperature: 0.3,
    max_tokens: 40,
  })
  return completion.choices[0]?.message?.content?.trim() || ""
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
  const { limited, retryAfter } = await isRateLimited(context.env.DB, rateKey, 30, 60, "auto-title")
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many requests", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  let body: { snippets?: unknown }
  try {
    body = await context.request.json() as { snippets?: unknown }
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const validSnippets = Array.isArray(body.snippets)
    ? body.snippets
        .slice(0, MAX_SNIPPETS)
        .map((s) => {
          if (typeof s !== "object" || s === null) return null
          const item = s as { kind?: unknown; text?: unknown }
          const text = typeof item.text === "string" ? item.text.trim().slice(0, MAX_SNIPPET_CHARS) : ""
          if (!text) return null
          return { kind: item.kind === "image" ? "image" : "text", text }
        })
        .filter((s): s is { kind: "text" | "image"; text: string } => s !== null)
    : []

  if (validSnippets.length === 0) {
    return new Response(JSON.stringify({ error: "At least one non-empty snippet is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const userPrompt = validSnippets
    .map((s, i) => (s.kind === "image" ? `${i + 1}. [image description] ${s.text}` : `${i + 1}. ${s.text}`))
    .join("\n")

  const geminiKey = context.env.GEMINI_API_KEY ||
    (typeof context.env.GEMINI_API_KEYS === "string" ? context.env.GEMINI_API_KEYS.split(",")[0]?.trim() : undefined)
  const openAiKey = context.env.OPENAI_API_KEY ||
    (typeof context.env.OPENAI_API_KEYS === "string" ? context.env.OPENAI_API_KEYS.split(",")[0]?.trim() : undefined)

  if (!context.env.GROQ_API_KEY && !geminiKey && !openAiKey) {
    return new Response(JSON.stringify({ error: "No AI service configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const attempts: Array<{ name: string; run: () => Promise<string> }> = []
  if (context.env.GROQ_API_KEY) attempts.push({ name: "groq", run: () => generateWithGroq(context.env.GROQ_API_KEY!, userPrompt) })
  if (geminiKey) attempts.push({ name: "gemini", run: () => generateWithGemini(geminiKey, userPrompt) })
  if (openAiKey) attempts.push({ name: "openai", run: () => generateWithOpenAI(openAiKey, userPrompt) })

  let anyAttemptCompleted = false
  let lastError = ""

  for (const attempt of attempts) {
    try {
      const resultText = await attempt.run()
      anyAttemptCompleted = true
      const title = cleanTitle(resultText)
      if (title) {
        return new Response(JSON.stringify({ title }), {
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
      logger.warn("Auto-title provider returned unusable title, trying next", { provider: attempt.name, raw: resultText })
    } catch (err: any) {
      lastError = err instanceof Error ? err.message : String(err)
      logger.warn("Auto-title provider failed, trying next", { provider: attempt.name, error: lastError })
    }
  }

  if (anyAttemptCompleted) {
    return new Response(JSON.stringify({ title: "" }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  logger.error("All auto-title providers failed", { error: lastError })
  return new Response(JSON.stringify({ error: "AI request failed" }), {
    status: 500,
    headers: { "Content-Type": "application/json", ...cors },
  })
}

function cleanTitle(raw: string): string {
  let t = raw.trim()
  t = t.replace(/^title\s*[:：]\s*/i, "")
  t = t.replace(/^["'`“”]+|["'`“”]+$/g, "").trim()
  t = t.replace(/^[:—–·•-]+|[:—–·•-]+$/g, "").trim()
  t = t.replace(/[.!…]+$/, "").trim()
  if (!t) return ""
  if (t.length > MAX_TITLE_CHARS) {
    const cut = t.slice(0, MAX_TITLE_CHARS)
    const lastSpace = cut.lastIndexOf(" ")
    t = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd().replace(/[.!…]+$/, "").trimEnd()
  }
  if (GENERIC_TITLE_PATTERN.test(t)) return ""
  if (/^(i\s+)?(can'?t|cannot|couldn'?t|unable|unfortunately|sorry|failed|no (title|meaningful)|here is|here's)/i.test(t)) return ""
  if (/\b(couldn'?t|cannot|unable to)\b/i.test(t)) return ""
  return t
}

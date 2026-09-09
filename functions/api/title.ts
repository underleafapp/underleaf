import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import { runAiChain, NoAiServiceConfiguredError } from "./utils/ai-chain"
import { generateDocumentTitleWithGemini } from "./agent/title-generator"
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
const GENERIC_TITLE_PATTERN = /^(document|assignment|report|lab report|research paper|thesis|resume|untitled|untitled document|my document|paper|essay|project|note|article|draft|document \d+)$/i

const SYSTEM_PROMPT = `You are a document title generator for an academic document editor.

Given excerpts from the start of a document (text sections and image descriptions), generate a concise, professional document title of 2-6 words that accurately reflects the content.

Rules:
- Return ONLY the title itself. Never output anything else: no quotes, no labels like "Title:", no trailing punctuation, no explanations, no commentary, no markdown.
- NEVER refuse or apologize. Never write sentences like "I couldn't generate a title" or "Here is a title for you". Even if the excerpts seem insufficient, always produce a title — pick the most representative phrase from the excerpts.
- Prefer the most specific topic over a generic category.
- If the excerpts already contain a clear title, keep or closely adapt it.`

const USER_PROMPT_TEMPLATE = (userPrompt: string) => `Here are excerpts from the start of the document:\n\n${userPrompt}`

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

  let body: { message?: unknown; snippets?: unknown }
  try {
    body = (await context.request.json()) as { message?: unknown; snippets?: unknown }
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const messageText = typeof body.message === "string" ? body.message.trim() : ""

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

  if (validSnippets.length === 0 && !messageText) {
    return new Response(JSON.stringify({ error: "At least one non-empty snippet or message is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const snippetPrompt = validSnippets
    .map((s, i) => (s.kind === "image" ? `${i + 1}. [image description] ${s.text}` : `${i + 1}. ${s.text}`))
    .join("\n")

  const userPrompt = messageText
    ? (snippetPrompt ? `User message: ${messageText}\n\nExcerpts:\n${snippetPrompt}` : `User message: ${messageText}`)
    : snippetPrompt

  try {
    // If Gemini is configured, use Gemini directly per system instructions
    if (context.env.GEMINI_API_KEY || context.env.GEMINI_API_KEYS) {
      const geminiTitle = await generateDocumentTitleWithGemini(
        context.env,
        messageText || userPrompt,
        undefined,
        logger,
      )
      if (geminiTitle) {
        return new Response(JSON.stringify({ title: geminiTitle }), {
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
    }

    const result = await runAiChain(context.env, {
      systemPrompt: SYSTEM_PROMPT,
      userContent: USER_PROMPT_TEMPLATE(userPrompt),
      maxTokens: 40,
      temperature: 0.3,
      accept: (text) => cleanTitle(text) !== "",
    }, logger)

    if (!result) {
      // Providers completed but none produced a usable title
      return new Response(JSON.stringify({ title: "" }), {
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    return new Response(JSON.stringify({ title: cleanTitle(result.text) }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err) {
    if (err instanceof NoAiServiceConfiguredError) {
      return new Response(JSON.stringify({ error: "No AI service configured" }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    logger.error("Auto-title failed", { error: err })
    return new Response(JSON.stringify({ error: "AI request failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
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

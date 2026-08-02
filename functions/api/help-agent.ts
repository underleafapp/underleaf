import { GoogleGenAI } from "@google/genai"
import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import { readJsonBody, truncate, MAX_AI_TEXT, MAX_HELP_AGENT_BODY } from "./utils/limits"
import type { Logger } from "./utils/logger"

interface Env {
  GEMINI_API_KEY: string
  DB: D1Database
}

interface Message {
  role: "user" | "assistant"
  content: string
}

const SYSTEM_PROMPT = `You are a helpful support assistant for **Underleaf** — an AI-powered document editor that turns assignments into beautiful PDFs.

Your role is to answer questions about how to use the app. Be concise and helpful.

## Key facts about Underleaf:
- It's a block-based document editor (blocks: cover, section, code, image, problem, table, toc, appendix, hr, pagebreak, math, barchart, callout, blockquote, definition, contact, experience, education, project)
- PDF compilation uses Typst WASM (in-browser, no server)
- Built with React 19 + TypeScript + Vite
- AI assistant can edit document blocks directly via tool calls (but you cannot — you can only answer questions)
- Documents are saved to the cloud (Cloudflare R2 + D1) and auto-synced
- Keyboard shortcuts: S (save), Z (undo), ⇧Z/Y (redo), ⏎ (compile), ⇧⏎ (download), N (new), B (blocks panel), J (preview panel), H (version history)
- Open source project

## What you CAN do:
- Answer questions about features, block types, keyboard shortcuts, and workflows
- Provide guidance on how to accomplish tasks in the app
- Explain concepts and features

## What you CANNOT do:
- Make tool calls (no editing blocks, no setting titles, etc.)
- Access user documents or data

Keep responses concise and practical. If you don't know something, say so honestly.`

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { request, env } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (request.method === "OPTIONS") {
    return new Response(null, { headers: cors })
  }

  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: cors })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const helpRateLimit = 30
  const rateKey = sessionUser.user.id || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, rateKey, helpRateLimit, 60, "ai")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  try {
    const parsed = await readJsonBody<{ messages: Message[]; topic?: string }>(request, MAX_HELP_AGENT_BODY)
    if (!parsed.ok) return parsed.response
    const { messages: rawMessages, topic } = parsed.body

    if (!rawMessages || !Array.isArray(rawMessages) || rawMessages.length === 0) {
      return new Response("Messages are required", { status: 400, headers: cors })
    }

    const messages = rawMessages.slice(-10).map((m) => ({
      role: m.role,
      content: truncate(m.content, MAX_AI_TEXT),
    }))

    const systemPrompt = topic
      ? `${SYSTEM_PROMPT}\n\nThe user is currently viewing the "${topic.replace(/-/g, " ")}" guide. Tailor your answers to this topic when relevant.`
      : SYSTEM_PROMPT

    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })
    const contents = messages.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }))

    const response = await ai.models.generateContentStream({
      model: "gemini-3.5-flash-lite",
      contents,
      config: { systemInstruction: systemPrompt },
    })

    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of response) {
            if (chunk.text) {
              const data = JSON.stringify({ content: chunk.text })
              controller.enqueue(encoder.encode(`data: ${data}\n\n`))
            }
          }
          controller.close()
        } catch (err) {
          controller.error(err)
        }
      },
    })

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        ...cors,
      },
    })
  } catch (err: any) {
    logger.error("Help agent request failed", { error: err.message || String(err) })
    return new Response(JSON.stringify({ error: err.message || "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

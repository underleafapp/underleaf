import { streamText } from "ai"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import type { Logger } from "./utils/logger"

interface Env {
  GEMINI_API_KEY: string
  AGENT_SESSIONS: KVNamespace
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
- Documents are saved to IndexedDB in the browser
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

  const userPlan = "anonymous"
  const helpRateLimit = userPlan === "premium" ? 60 : userPlan === "free" ? 30 : 10
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, helpRateLimit, 60, "ai")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  try {
    const { messages: rawMessages, topic } = (await request.json()) as { messages: Message[]; topic?: string }

    if (!rawMessages || !Array.isArray(rawMessages) || rawMessages.length === 0) {
      return new Response("Messages are required", { status: 400, headers: cors })
    }

    const messages = rawMessages.slice(-10)

    const google = createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY })

    const systemPrompt = topic
      ? `${SYSTEM_PROMPT}\n\nThe user is currently viewing the "${topic.replace(/-/g, " ")}" guide. Tailor your answers to this topic when relevant.`
      : SYSTEM_PROMPT

    const result = streamText({
      model: google("gemini-3.5-flash-lite"),
      system: systemPrompt,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    })

    const encoder = new TextEncoder()

    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of result.textStream) {
            const data = JSON.stringify({ content: chunk })
            controller.enqueue(encoder.encode(`data: ${data}\n\n`))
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
    return new Response(JSON.stringify({ error: err.message || "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

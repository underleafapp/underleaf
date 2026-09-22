import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/response"
import { readJsonBody, MAX_AI_TEXT } from "./utils/limits"
import { runAiChain, NoAiServiceConfiguredError } from "./utils/ai-chain"
import {
  extractJson,
  parseStructuredOutput,
  structuredJsonSchema,
  STRUCTURED_TABLE_SCHEMA,
  STRUCTURED_CHART_SCHEMA,
  MAX_STRUCTURED_ATTEMPTS,
  type StructuredContext,
} from "./utils/structured-ai"
import type { Logger } from "./utils/logger"
import type { AiEnv, ApiEnv } from "./types/environment"
import { getLogger } from "./types/context"
import { z } from "zod"

type Env = ApiEnv & AiEnv

const SYSTEM_PROMPTS: Record<string, string> = {
  rewrite: "Rewrite the following text to improve clarity, flow, and structure. Keep the same meaning and approximate length. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
  grammar: "Fix all grammar, spelling, punctuation, and syntax errors in the following text. Preserve the original meaning, tone, and style. Return ONLY the corrected text without any explanation, prefixes, or labels.",
  summarize: "Summarize the following text concisely while preserving all key information and main points. Return ONLY the summary without any explanation, prefixes, or labels.",
  formal: "Rewrite the following text in a formal academic style using appropriate vocabulary, precise language, and professional tone. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
  optimize: "Optimize the following code for performance and efficiency while preserving its exact behavior and output. Avoid micro-optimizations that reduce readability. Return ONLY the optimized code without any explanation, prefixes, or labels.",
  simplify: "Simplify the following code by removing unnecessary complexity, duplication, and verbosity while preserving its exact behavior and output. Return ONLY the simplified code without any explanation, prefixes, or labels.",
  comment: "Add helpful comments, docstrings, and JSDoc to the following code to make it easier to understand, while preserving its exact behavior and output. Avoid trivial or redundant comments. Return ONLY the code with comments without any explanation, prefixes, or labels.",
  decomment: "Remove all comments and docstrings from the following code while preserving its exact behavior and output. Return ONLY the code without any explanation, prefixes, or labels.",
  custom: "",
}

const CONTEXT_INSTRUCTIONS: Record<string, string> = {
  code: "The content is source code. Respond with ONLY the raw code — no markdown fences, no explanations, no backticks, no labels.",
  math: "The content is a math equation. Respond with ONLY a valid Typst math expression — no $ or $$ delimiters, no LaTeX backslash commands (e.g. \\frac, \\sqrt, \\sum, \\begin{}), no markdown code fences, no explanations, prefixes, or labels.",
  text: "",
  table: 'The content is a table serialized as JSON with shape {"headers": ["string"], "rows": [["string"]]}. Respond with ONLY a valid JSON object matching exactly that shape — no markdown code fences, no backticks, no labels, no explanations. Every row must have exactly as many cells as the headers array. Use plain text in cells, not markdown.',
  chart: 'The content is a bar chart serialized as JSON with shape {"title": "string", "labels": ["string"], "datasets": [{"label": "string", "data": [number]}]}. Respond with ONLY a valid JSON object matching exactly that shape — no markdown code fences, no backticks, no labels, no explanations. Every dataset\'s "data" array must have exactly the same number of numeric values as "labels". Do not quote numeric values.',
  mermaid: "The content is a Mermaid diagram definition. Respond with ONLY valid Mermaid DSL source code — no markdown code fences, no backticks, no labels, no explanations, no prose. When asked to generate a new diagram, output the complete Mermaid DSL for the requested diagram type (e.g. flowchart, sequenceDiagram, classDiagram, stateDiagram, gantt, pie). Preserve the existing diagram type and semantics unless the user asks to change them.",
}

const MATH_LABEL_PREFIX = /^(?:typst|result|equation|math|answer|solution)\s*:\s*/i

const STRUCTURED_CONTEXTS: ReadonlySet<string> = new Set(["table", "chart"])
const INLINE_CONTEXTS = ["text", "code", "math", "table", "chart", "mermaid"] as const

const inlineAiRequestSchema = z.object({
  text: z.string().optional(),
  action: z.string().optional(),
  prompt: z.string().optional(),
  context: z.enum(INLINE_CONTEXTS).optional(),
})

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

// A response that starts on a fence line (```, ```mermaid, ~~~, or a single
// backtick) is treated as a fenced block: the opening fence line is dropped
// and everything from the first closing-fence line onward (including any
// trailing prose the model appended) is discarded.
const MERMAID_FENCE_OPEN = /^(`{3,}|~{3,}|`)[^\n]*\n/
const MERMAID_FENCE_CLOSE = /^\s*(`{3,}|~{3,}|`)\s*$/m

/**
 * Strip markdown code fences around a Mermaid response. Non-fenced responses
 * pass through untouched (the model is told to return raw DSL). Fenced
 * responses lose only the fence markers, plus any prose after the closing
 * fence — the diagram body itself is returned verbatim.
 */
export function sanitizeMermaidResult(raw: string): string {
  const out = raw.trim()

  const open = out.match(MERMAID_FENCE_OPEN)
  if (!open) return out

  let body = out.slice(open[0].length)
  const closeLine = body.search(MERMAID_FENCE_CLOSE)
  if (closeLine !== -1) {
    body = body.slice(0, closeLine)
  } else {
    // Closing fence glued to the last content line (e.g. "```mermaid\nA-->B```").
    const char = open[1][0]
    const minRun = open[1].length > 1 ? 2 : 1
    body = body.replace(new RegExp(`${char}{${minRun},}\\s*$`), "")
  }

  return body.trim()
}

async function runStructuredAi(
  env: Env,
  logger: Logger,
  opts: { context: StructuredContext; systemPrompt: string; userContent: string },
): Promise<{ ok: true; result: string; data: Record<string, unknown> } | { ok: false; error: string; diagnostic?: string }> {
  let content = opts.userContent
  let lastError = ""
  for (let attempt = 1; attempt <= MAX_STRUCTURED_ATTEMPTS; attempt++) {
    const result = await runAiChain(
      env,
      {
        systemPrompt: opts.systemPrompt,
        userContent: content,
        maxTokens: 8000,
        temperature: 0.3,
        accept: (t) => extractJson(t) !== null,
        structured: {
          name: `${opts.context}_data`,
          schema: structuredJsonSchema(opts.context),
        },
      },
      logger,
    )
    if (!result) {
      lastError = "the AI returned an empty response"
      content += "\n\nYour previous response was empty. Return ONLY valid JSON matching the required shape."
      continue
    }
    const parsed = parseStructuredOutput(opts.context, result.text)
    if (parsed.ok) {
      return { ok: true, result: JSON.stringify(parsed.data), data: parsed.data }
    }
    lastError = parsed.error
    content += `\n\nYour previous response was invalid: ${parsed.error}. Return ONLY valid JSON matching the required shape.`
  }
  return { ok: false, error: `The AI returned invalid ${opts.context} data`, diagnostic: lastError }
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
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
    }>(context.request, 128 * 1024, cors)
    if (!parsed.ok) return parsed.response
    const requestBody = inlineAiRequestSchema.safeParse(parsed.body)
    if (!requestBody.success) {
      return new Response(JSON.stringify({ error: "Invalid inline AI request payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    const { text, action, prompt: customPrompt, context: ctx } = requestBody.data

    if ((text?.length ?? 0) > MAX_AI_TEXT || (customPrompt?.length ?? 0) > MAX_AI_TEXT) {
      return new Response(JSON.stringify({ error: `Text exceeds ${MAX_AI_TEXT.toLocaleString()} character limit` }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (!action || !Object.hasOwn(SYSTEM_PROMPTS, action)) {
      return new Response(JSON.stringify({ error: "Invalid action. Must be one of: rewrite, grammar, summarize, formal, optimize, simplify, comment, decomment, custom" }), {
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

    const isStructured = ctx ? STRUCTURED_CONTEXTS.has(ctx) : false
    if (isStructured && typeof text === "string" && text.trim() !== "") {
      const structuredInput = (() => {
        try {
          return JSON.parse(text) as unknown
        } catch {
          return undefined
        }
      })()
      try {
        const schema = ctx === "table" ? STRUCTURED_TABLE_SCHEMA : STRUCTURED_CHART_SCHEMA
        if (structuredInput === undefined || !schema.safeParse(structuredInput).success) throw new Error("invalid")
      } catch {
        return new Response(JSON.stringify({ error: `Invalid ${ctx} data` }), {
          status: 400,
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
    }

    const ctxInstruction = CONTEXT_INSTRUCTIONS[ctx || "text"] || ""
    let systemPrompt: string
    if (action === "custom" && customPrompt) {
      systemPrompt = text?.trim() ? `${customPrompt}\n\n${ctxInstruction}` : ctxInstruction
    } else {
      systemPrompt = [SYSTEM_PROMPTS[action], ctxInstruction].filter(Boolean).join("\n\n")
    }

    const userContent = text?.trim() || customPrompt?.trim() || ""

    if (isStructured) {
      const attempt = await runStructuredAi(context.env, logger, {
        context: ctx as StructuredContext,
        systemPrompt,
        userContent,
      })
      if (!attempt.ok) {
        logger.warn("Inline AI structured output validation failed", {
          context: ctx,
          diagnostic: attempt.diagnostic?.slice(0, 500),
        })
        return new Response(JSON.stringify({ error: attempt.error }), {
          status: 422,
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
      return new Response(
        JSON.stringify({ result: attempt.result, data: attempt.data }),
        { headers: { "Content-Type": "application/json", ...cors } },
      )
    }

    const result = await runAiChain(context.env, {
      systemPrompt,
      userContent,
      maxTokens: 4000,
      temperature: 0.3,
    }, logger)
    let resultText = result?.text ?? ""

    if (ctx === "math" && resultText) {
      resultText = sanitizeMathResult(resultText)
    }

    if (ctx === "mermaid" && resultText) {
      resultText = sanitizeMermaidResult(resultText)
    }

    return new Response(JSON.stringify({ result: resultText }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err) {
    if (err instanceof NoAiServiceConfiguredError) {
      return new Response(JSON.stringify({ error: "No AI service configured" }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    logger.error("Inline AI request failed", { error: err })
    return new Response(JSON.stringify({ error: "AI request failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

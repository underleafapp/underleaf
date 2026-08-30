import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders, json } from "./utils/cors"
import { readJsonBody, truncate, serializedSize, MAX_AI_NODES, MAX_AI_NODE_DATA, MAX_ERROR_TEXT } from "./utils/limits"
import { runAiChain, NoAiServiceConfiguredError } from "./utils/ai-chain"
import { documentContentSchema } from "./utils/document-validation"
import type { DocumentContent } from "./utils/document-validation"
import type { Logger } from "./utils/logger"

interface Env {
  GROQ_API_KEY?: string
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
  DB: D1Database
}

interface CompileCulprit {
  nodeId: string
  nodeType?: string
  error: string
}

const SYSTEM_PROMPT = `You repair compilation errors in Underleaf, a Typst document editor.
The document is Plate/Slate JSON. Return ONLY JSON with either:
{"operations":[{"type":"replaceNode","nodeId":"stable-id","node":{...},"explanation":"..."}]}
or {"globalError":"explanation"}.

Every replacement node must be a valid Plate element with the same id as nodeId, a non-empty type, and a children array. Preserve all unrelated fields and children. Do not return blocks, block data, markdown, or editor projections.`

function validNodeReplacement(value: unknown, nodeId: string): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const node = value as Record<string, unknown>
  return node.id === nodeId && typeof node.type === "string" && node.type.length > 0 && Array.isArray(node.children)
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const cors = getCorsHeaders(context.request.headers.get("Origin"))

  if (context.request.method === "OPTIONS") return new Response(null, { headers: cors })
  if (context.request.method !== "POST") return json({ error: "Method not allowed" }, 405, cors)

  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  const rateKey = sessionUser.user.id || context.request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(context.env.DB, rateKey, 20, 60, "fix-with-ai")
  if (limited) return json({ error: "Too many requests", retryAfter }, 429, { ...cors, "Retry-After": String(retryAfter ?? 60) })

  try {
    const bodyResult = await readJsonBody<{
      error?: unknown
      content?: unknown
      culprits?: unknown
    }>(context.request, 2 * 1024 * 1024)
    if (!bodyResult.ok) return bodyResult.response
    const { error, content, culprits } = bodyResult.body

    if (typeof error !== "string" || !error.trim()) return json({ error: "Error message is required" }, 400, cors)
    const contentValidation = documentContentSchema.safeParse(content)
    if (!contentValidation.success) return json({ error: "A valid V2 Plate content value is required" }, 400, cors)
    if (serializedSize(contentValidation.data) > MAX_AI_NODE_DATA * MAX_AI_NODES) {
      return json({ error: "Document content exceeds the AI repair limit" }, 413, cors)
    }

    const safeCulprits = Array.isArray(culprits)
      ? culprits.slice(0, MAX_AI_NODES).filter((item): item is CompileCulprit => {
        if (!item || typeof item !== "object") return false
        const value = item as Record<string, unknown>
        return typeof value.nodeId === "string" && typeof value.error === "string"
      })
      : []
    const nodeDetails = (contentValidation.data as DocumentContent).slice(0, MAX_AI_NODES)
      .map((node) => JSON.stringify(node)).join("\n")
    const culpritDetails = safeCulprits
      .map((culprit) => `${culprit.nodeId}${culprit.nodeType ? ` [${culprit.nodeType}]` : ""}: ${truncate(culprit.error, MAX_ERROR_TEXT)}`)
      .join("\n")

    const prompt = `COMPILATION ERROR:\n${truncate(error, MAX_ERROR_TEXT)}\n\nCULPRIT NODES:\n${culpritDetails || "None identified"}\n\nTOP-LEVEL PLATE CONTENT:\n${nodeDetails}\n\nSuggest the smallest valid native operation(s) that repair the compilation error.`
    const result = await runAiChain(context.env, {
      systemPrompt: SYSTEM_PROMPT,
      userContent: prompt,
      maxTokens: 8000,
      temperature: 0.3,
    }, logger)

    const cleanedText = (result?.text ?? "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim()
    const jsonMatch = cleanedText.match(/\{[\s\S]*\}/)
    if (!jsonMatch) return json({ error: "AI response was not valid JSON" }, 500, cors)

    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>
    if (Array.isArray(parsed.operations)) {
      parsed.operations = parsed.operations.filter((operation): operation is Record<string, unknown> => {
        if (!operation || typeof operation !== "object") return false
        const value = operation as Record<string, unknown>
        return value.type === "replaceNode" && typeof value.nodeId === "string" && validNodeReplacement(value.node, value.nodeId)
      }).map((operation) => ({
        type: "replaceNode",
        nodeId: operation.nodeId,
        node: operation.node,
        explanation: typeof operation.explanation === "string" ? operation.explanation : "Fix suggested by AI",
      }))
    }
    return json(parsed, 200, cors)
  } catch (err) {
    if (err instanceof NoAiServiceConfiguredError) return json({ error: "AI service is not configured (missing AI keys)" }, 503, cors)
    logger.error("Native compile repair failed", { error: err })
    return json({ error: "AI fix request failed" }, 500, cors)
  }
}

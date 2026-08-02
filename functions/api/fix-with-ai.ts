import { GoogleGenAI } from "@google/genai"
import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { getCorsHeaders } from "./utils/cors"
import { readJsonBody, truncate, serializedSize, MAX_AI_BLOCKS, MAX_AI_BLOCK_DATA, MAX_ERROR_TEXT } from "./utils/limits"
import type { Logger } from "./utils/logger"

interface Env {
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  DB: D1Database
}

interface CulpritBlock {
  blockId: string
  blockType: string
  blockName?: string
  error: string
}

interface SanitizedBlock {
  id: string
  type: string
  name?: string
  data: Record<string, unknown>
}

const SYSTEM_PROMPT = `You are an AI assistant that fixes compilation errors in a Typst-based document editor called Underleaf.

The document is composed of blocks. Each block has a type and data fields. The compilation uses Typst (not LaTeX).

COMMON ERROR CAUSES BY BLOCK TYPE:

1. MATH BLOCKS (type: "math"):
   - Typst math uses $...$ for inline and $ ... $ for display
   - LaTeX-style math commands need conversion (\\frac -> /, \\sum -> sum, etc.)
   - Empty equations cause errors

2. SECTION BLOCKS (type: "section"):
   - content is markdown text
   - Unescaped special characters =, ~, {, } in markdown

3. CODE BLOCKS (type: "code"):
   - code field contains source code
   - Backticks inside code blocks need proper Typst formatting

4. CALLOUT / BLOCKQUOTE (type: "callout" / "blockquote"):
   - content/quote is markdown
   - Unescaped Typst special characters

5. TABLE BLOCKS (type: "table"):
   - headers and rows contain text
   - Empty cells should be valid strings

6. BAR CHART BLOCKS (type: "barchart"):
   - datasets data arrays must all be the same length as labels

For each block that needs a fix, analyze the error and suggest specific data changes.
Return ONLY a JSON object with a "fixes" array. Each fix has:
- blockId: the block's id
- updatedData: the ENTIRE data object for the block with the fix applied
- explanation: what was wrong and what was changed

If no specific block fix is possible (non-block error), return {"globalError": "explanation"}

Do NOT add any text before or after the JSON.`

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
  const { limited, retryAfter } = await isRateLimited(context.env.DB, rateKey, 20, 60, "fix-with-ai")
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many requests", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  try {
    const bodyResult = await readJsonBody<{
      error?: string
      culpritBlocks?: CulpritBlock[]
      blocks?: SanitizedBlock[]
    }>(context.request, 2 * 1024 * 1024)
    if (!bodyResult.ok) return bodyResult.response
    const { error, culpritBlocks, blocks } = bodyResult.body

    if (!error) {
      return new Response(JSON.stringify({ error: "Error message is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const geminiKey = context.env.GEMINI_API_KEY ||
      (typeof context.env.GEMINI_API_KEYS === "string" ? context.env.GEMINI_API_KEYS.split(",")[0]?.trim() : undefined)
    if (!geminiKey) {
      return new Response(JSON.stringify({ error: "AI service is not configured (missing Gemini API key)" }), {
        status: 503,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const sanitizedError = truncate(error, MAX_ERROR_TEXT)

    const blockDetails = (blocks || [])
      .slice(0, MAX_AI_BLOCKS)
      .filter((b) => b && typeof b === "object" && serializedSize(b) <= MAX_AI_BLOCK_DATA)
      .map(b =>
        `${b.id} [${b.type}${b.name ? `: ${b.name}` : ""}]: ${JSON.stringify(b.data)}`
      ).join("\n")

    const culpritDetails = (culpritBlocks || [])
      .slice(0, MAX_AI_BLOCKS)
      .map(c =>
        `${c.blockId} [${c.blockType}${c.blockName ? `: ${c.blockName}` : ""}]: ${truncate(c.error, MAX_ERROR_TEXT)}`
      ).join("\n")

    const prompt = `COMPILATION ERROR:
${sanitizedError}

CULPRIT BLOCKS (blocks that likely caused the error):
${culpritDetails || "No specific culprit blocks identified"}

ALL BLOCKS (full document state):
${blockDetails}

Analyze the error and suggest fixes. For each block that needs a fix, return updated data that fixes the issue.`

    const ai = new GoogleGenAI({ apiKey: geminiKey })
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: { systemInstruction: SYSTEM_PROMPT, maxOutputTokens: 8000 },
    })

    const rawText = response.text?.trim() || ""
    const cleanedText = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim()
    const jsonMatch = cleanedText.match(/\{[\s\S]*\}/)

    if (!jsonMatch) {
      logger.warn("AI fix returned non-JSON response", { rawText })
      return new Response(JSON.stringify({ error: "AI response was not valid JSON" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    let parsed: any
    try {
      parsed = JSON.parse(jsonMatch[0])
    } catch {
      logger.error("Failed to parse AI JSON response", { jsonText: jsonMatch[0] })
      return new Response(JSON.stringify({ error: "Failed to parse AI response" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (Array.isArray(parsed.fixes)) {
      parsed.fixes = parsed.fixes.map((f: any) => ({
        blockId: f.blockId || f.block_id || f.id,
        updatedData: f.updatedData || f.updated_data || f.data || {},
        explanation: f.explanation || f.message || "Fix suggested by AI",
      })).filter((f: any) => f.blockId && f.updatedData)
    }

    return new Response(JSON.stringify(parsed), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: any) {
    const errorMsg = err instanceof Error ? err.message : String(err)
    logger.error("Fix with AI request failed", { error: errorMsg })
    return new Response(JSON.stringify({ error: `AI fix request failed: ${errorMsg}` }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

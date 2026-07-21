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

interface FixSuggestion {
  blockId: string
  updatedData: Record<string, unknown>
  explanation: string
}

const SYSTEM_PROMPT = `You are an AI assistant that fixes compilation errors in a Typst-based document editor called Underleaf.

The document is composed of blocks. Each block has a type and data fields. The compilation uses Typst (not LaTeX).

COMMON ERROR CAUSES BY BLOCK TYPE:

1. MATH BLOCKS (type: "math"):
   - Typst math uses $...$ for inline and $ ... $ for display
   - LaTeX-style math commands need conversion (\\frac -> /, \\sum -> sum, etc.)
   - Empty equations cause errors
   - Special characters need escaping
   - Common mistake: using LaTeX commands that don't exist in Typst

2. SECTION BLOCKS (type: "section"):
   - content is markdown text
   - Unescaped special characters =, ~, {, } in markdown

3. CODE BLOCKS (type: "code"):
   - code field contains source code
   - Backticks inside code blocks need proper Typst formatting
   - Language must be a valid Typst syntax highlighting identifier

4. CALL OUT / BLOCKQUOTE (type: "callout" / "blockquote"):
   - content/quote is markdown
   - Unescaped Typst special characters

5. TABLE BLOCKS (type: "table"):
   - headers and rows contain text
   - Empty cells should be valid strings

6. BAR CHART BLOCKS (type: "barchart"):
   - datasets data arrays must all be the same length as labels
   - Numbers should be valid Typst numbers

For each culprit block, analyze the error and suggest specific data changes.
Return ONLY a JSON object with a "fixes" array. Each fix has:
- blockId: the culprit block's id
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

  const ip = context.request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(context.env.AGENT_SESSIONS, ip, 20, 60, "fix-with-ai")
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many requests", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  try {
    const { error, culpritBlocks, blocks } = await context.request.json() as {
      error?: string
      culpritBlocks?: CulpritBlock[]
      blocks?: SanitizedBlock[]
    }

    if (!error) {
      return new Response(JSON.stringify({ error: "Error message is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const blockDetails = (blocks || []).map(b =>
      `${b.id} [${b.type}${b.name ? `: ${b.name}` : ""}]: ${JSON.stringify(b.data)}`
    ).join("\n")

    const culpritDetails = (culpritBlocks || []).map(c =>
      `${c.blockId} [${c.blockType}${c.blockName ? `: ${c.blockName}` : ""}]: ${c.error}`
    ).join("\n")

    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: context.env.GROQ_API_KEY,
    })

    const model = groq.chat("llama-3.3-70b-versatile")

    const prompt = `COMPILATION ERROR:
${error}

CULPRIT BLOCKS (blocks that likely caused the error):
${culpritDetails || "No specific culprit blocks identified"}

ALL BLOCKS (full document state):
${blockDetails}

Analyze the error and suggest fixes. For each culprit block, return updated data that fixes the issue.`

    const result = await generateText({
      model,
      system: SYSTEM_PROMPT,
      prompt,
      temperature: 0.2,
      maxTokens: 8000,
    })

    const rawText = result.text.trim()
    const jsonMatch = rawText.match(/\{[\s\S]*\}/)
    if (!jsonMatch) {
      return new Response(JSON.stringify({ error: "AI response was not valid JSON" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const parsed = JSON.parse(jsonMatch[0])
    return new Response(JSON.stringify(parsed), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: any) {
    logger.error("Fix with AI request failed", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "AI fix request failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

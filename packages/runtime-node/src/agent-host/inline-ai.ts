import { z } from "zod"
import { LOCAL_AGENT_IDS } from "@underleaf/contracts/agent/local-agent"
import { MAX_STRUCTURED_ATTEMPTS, STRUCTURED_CHART_SCHEMA, STRUCTURED_TABLE_SCHEMA, parseStructuredOutput, type StructuredContext } from "./inline-ai-structured"

/**
 * Inline AI (rewrite a paragraph, fix a table, draw a diagram, ...) answered
 * by the person's own Claude or Codex. The prompts and output cleanup
 * came from the hosted API; the model call is `complete`, one agent run with
 * no tools.
 */

export const INLINE_AI_TEXT_MAX = 50_000
const INLINE_CONTEXTS = ["text", "code", "math", "table", "chart", "mermaid"] as const

export const INLINE_AI_REQUEST_SCHEMA = z.object({
  text: z.string().max(INLINE_AI_TEXT_MAX).optional(),
  action: z.string().max(40),
  prompt: z.string().max(INLINE_AI_TEXT_MAX).optional(),
  context: z.enum(INLINE_CONTEXTS).optional(),
  agent: z.enum(LOCAL_AGENT_IDS).optional(),
})
export type InlineAiRequest = z.infer<typeof INLINE_AI_REQUEST_SCHEMA>

/** Runs one prompt through an agent and resolves its final answer. */
export type InlineCompletion = (prompt: string, signal: AbortSignal) => Promise<string>

export class InlineAiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = "InlineAiError"
  }
}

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
  math: "The content is a math equation. Respond with ONLY a valid LaTeX math expression (KaTeX-compatible, e.g. \\frac, \\sqrt, \\sum) — no $ or $$ delimiters, no markdown code fences, no explanations, prefixes, or labels.",
  text: "",
  table: 'The content is a table serialized as JSON with shape {"headers": ["string"], "rows": [["string"]]}. Respond with ONLY a valid JSON object matching exactly that shape — no markdown code fences, no backticks, no labels, no explanations. Every row must have exactly as many cells as the headers array. Use plain text in cells, not markdown.',
  chart: 'The content is a bar chart serialized as JSON with shape {"title": "string", "labels": ["string"], "datasets": [{"label": "string", "data": [number]}]}. Respond with ONLY a valid JSON object matching exactly that shape — no markdown code fences, no backticks, no labels, no explanations. Every dataset\'s "data" array must have exactly the same number of numeric values as "labels". Do not quote numeric values.',
  mermaid: "The content is a Mermaid diagram definition. Respond with ONLY valid Mermaid DSL source code — no markdown code fences, no backticks, no labels, no explanations, no prose. When asked to generate a new diagram, output the complete Mermaid DSL for the requested diagram type (e.g. flowchart, sequenceDiagram, classDiagram, stateDiagram, gantt, pie). Preserve the existing diagram type and semantics unless the user asks to change them.",
}

const MATH_LABEL_PREFIX = /^(?:latex|tex|typst|result|equation|math|answer|solution)\s*:\s*/i

const STRUCTURED_CONTEXTS: ReadonlySet<string> = new Set(["table", "chart"])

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

/** What the agent is told; inline AI answers must be the replacement content and nothing else. */
export function inlineAiPrompt(instructions: string, content: string): string {
  return [
    "You are the inline AI of a document editor. Answer with the replacement content only: no preamble, no explanation, no questions, and do not use any tools.",
    instructions,
    content ? `Content:\n<content>\n${content}\n</content>` : "",
  ].filter(Boolean).join("\n\n")
}

/** Validates a request and returns `{ result, data? }` as the hosted API did. */
export async function runInlineAi(request: InlineAiRequest, complete: InlineCompletion, signal: AbortSignal): Promise<{ result: string; data?: Record<string, unknown> }> {
  const { text, action, prompt: customPrompt, context } = request
  if (!Object.hasOwn(SYSTEM_PROMPTS, action)) throw new InlineAiError(400, `Unknown action "${action}".`)
  if (action !== "custom" && !text?.trim()) throw new InlineAiError(400, "Text is required")
  if (action === "custom" && !customPrompt?.trim() && !text?.trim()) throw new InlineAiError(400, "Describe what you want")

  const isStructured = context ? STRUCTURED_CONTEXTS.has(context) : false
  if (isStructured && text?.trim()) {
    let input: unknown
    try { input = JSON.parse(text) } catch { input = undefined }
    const schema = context === "table" ? STRUCTURED_TABLE_SCHEMA : STRUCTURED_CHART_SCHEMA
    if (input === undefined || !schema.safeParse(input).success) throw new InlineAiError(400, `Invalid ${context} data`)
  }

  const contextInstruction = CONTEXT_INSTRUCTIONS[context ?? "text"] ?? ""
  const instructions = [action === "custom" ? customPrompt?.trim() : SYSTEM_PROMPTS[action], contextInstruction].filter(Boolean).join("\n\n")
  const content = text?.trim() ?? ""

  if (isStructured) {
    let prompt = inlineAiPrompt(instructions, content)
    let lastError = ""
    for (let attempt = 1; attempt <= MAX_STRUCTURED_ATTEMPTS; attempt++) {
      const answer = await complete(prompt, signal)
      const parsed = parseStructuredOutput(context as StructuredContext, answer)
      if (parsed.ok) return { result: JSON.stringify(parsed.data), data: parsed.data }
      lastError = parsed.error
      prompt += `\n\nYour previous answer was invalid: ${parsed.error}. Return ONLY valid JSON matching the required shape.`
    }
    throw new InlineAiError(422, `The AI returned invalid ${context} data (${lastError}).`)
  }

  let result = (await complete(inlineAiPrompt(instructions, content), signal)).trim()
  if (context === "math") result = sanitizeMathResult(result)
  if (context === "mermaid") result = sanitizeMermaidResult(result)
  if (context === "code") result = stripFence(result)
  return { result }
}

/** Agents like fences even when told not to; drop one that wraps the whole answer. */
function stripFence(raw: string): string {
  const fence = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(raw.trim())
  return fence ? fence[1]! : raw
}

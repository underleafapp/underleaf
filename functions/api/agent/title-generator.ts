import { cleanGeneratedTitle } from "../../../src/lib/document-title"

export interface GeminiTitleEnv {
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
}

export const GEMINI_TITLE_MODEL = "gemini-3.5-flash-lite"

const SYSTEM_PROMPT = `You are an expert document title generator for a document editor.
Given a user's initial prompt and any document excerpts, generate a concise, professional title of 2-6 words (maximum 50 characters) that accurately captures the topic of the document.

Rules:
- Return ONLY the title itself.
- Never output quotation marks, markdown formatting, trailing periods/punctuation, or prefixes like "Title:" or "Subject:".
- Prefer specific, descriptive topics over generic categories (e.g. "Photosynthesis in C3 Plants" instead of "Biology Lab Report").
- Never refuse or apologize. Always generate the best representative title.`

export function extractPlateTextPreview(nodes: unknown[], maxChars = 400): string {
  if (!Array.isArray(nodes) || nodes.length === 0) return ""
  const parts: string[] = []

  function walk(node: unknown) {
    if (!node || typeof node !== "object") return
    const obj = node as Record<string, unknown>
    if (typeof obj.text === "string" && obj.text.trim()) {
      parts.push(obj.text.trim())
    }
    if (Array.isArray(obj.children)) {
      for (const child of obj.children) {
        if (parts.join(" ").length >= maxChars) break
        walk(child)
      }
    }
  }

  for (const node of nodes) {
    if (parts.join(" ").length >= maxChars) break
    walk(node)
  }

  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, maxChars)
}

function getGeminiApiKeys(env: GeminiTitleEnv): string[] {
  if (typeof env.GEMINI_API_KEYS === "string") {
    return env.GEMINI_API_KEYS.split(",")
      .map((k) => k.trim())
      .filter(Boolean)
  }
  if (typeof env.GEMINI_API_KEY === "string" && env.GEMINI_API_KEY.trim()) {
    return [env.GEMINI_API_KEY.trim()]
  }
  return []
}

/**
 * Generates an auto-title for a document using Google Gemini based on the user's
 * first prompt and any existing document content.
 * Returns the cleaned title string, or null if generation was unsuccessful or invalid.
 */
export async function generateDocumentTitleWithGemini(
  env: GeminiTitleEnv,
  userMessage: string,
  documentContent?: unknown[],
  logger?: { warn: (...args: any[]) => void; info?: (...args: any[]) => void; error?: (...args: any[]) => void },
): Promise<string | null> {
  const keys = getGeminiApiKeys(env)
  if (keys.length === 0) {
    logger?.warn?.("[title-generator] No Gemini API keys configured")
    return null
  }

  const trimmedMessage = userMessage?.trim() || ""
  const docExcerpt = documentContent ? extractPlateTextPreview(documentContent) : ""

  if (!trimmedMessage && !docExcerpt) {
    return null
  }

  const userContent = docExcerpt
    ? `User message: ${trimmedMessage || "(none provided)"}\n\nDocument excerpt:\n${docExcerpt}`
    : `User message: ${trimmedMessage}`

  const { GoogleGenAI } = await import("@google/genai")

  for (const apiKey of keys) {
    try {
      const ai = new GoogleGenAI({ apiKey })
      const response = await ai.models.generateContent({
        model: GEMINI_TITLE_MODEL,
        contents: userContent,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          maxOutputTokens: 30,
          temperature: 0.3,
        },
      })

      const rawText = response.text?.trim()
      const title = cleanGeneratedTitle(rawText)
      if (title) {
        logger?.info?.("[title-generator] Generated title via Gemini", { title })
        return title
      }
      logger?.warn?.("[title-generator] Gemini generated empty or rejected title", { rawText })
    } catch (error) {
      logger?.warn?.("[title-generator] Gemini generation failed with key", {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return null
}

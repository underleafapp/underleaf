import OpenAI from "openai"
import { getCorsHeaders, json } from "./utils/cors"
import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"

interface Env {
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
  DB: D1Database
}

interface VisionResult {
  text?: string
  retryable?: boolean
  error?: string
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

const MAX_FILE_SIZE = 10 * 1024 * 1024
const RATE_LIMIT = 30
const RATE_LIMIT_PERIOD_SECONDS = 60
const GEMINI_MODEL = "gemini-3.1-flash-lite"
const FALLBACK_MODEL = "gpt-5.4-nano"
const IMAGE_PROMPT = "Extract all text if present, otherwise briefly describe the image. Be concise."

function splitKeys(value: string | undefined, single: string | undefined): string[] {
  return typeof value === "string"
    ? value.split(",").map((k) => k.trim()).filter(Boolean)
    : single ? [single] : []
}

async function tryGemini(apiKey: string, mimeType: string, imageData: string): Promise<VisionResult> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: IMAGE_PROMPT },
                { inline_data: { mime_type: mimeType, data: imageData } },
              ],
            },
          ],
        }),
      },
    )

    if (!res.ok) {
      const body = await res.text()
      return { retryable: res.status === 429 || res.status >= 500, error: body }
    }

    const data = await res.json() as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>
        }
      }>
    }

    const extracted = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? ""
    return { text: extracted }
  } catch (err) {
    return { retryable: true, error: err instanceof Error ? err.message : String(err) }
  }
}

async function tryOpenAI(apiKey: string, mimeType: string, imageData: string): Promise<VisionResult> {
  try {
    const openai = new OpenAI({ apiKey })
    const completion = await openai.chat.completions.create({
      model: FALLBACK_MODEL,
      messages: [
        { role: "system", content: IMAGE_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: "Analyze this image." },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageData}` } },
          ],
        },
      ],
      max_tokens: 300,
      temperature: 0.2,
    })
    const extracted = completion.choices[0]?.message?.content?.trim() ?? ""
    return { text: extracted }
  } catch (err) {
    return { retryable: true, error: err instanceof Error ? err.message : String(err) }
  }
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (request.method === "OPTIONS") {
    return new Response(null, { headers: cors })
  }

  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405, cors)
  }

  const session = await getSessionUser(request, env)
  if (!session) {
    return json({ error: "Authentication required" }, 401, cors)
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, RATE_LIMIT, RATE_LIMIT_PERIOD_SECONDS, "ocr")
  if (limited) {
    return json({ error: "Too many requests", retryAfter }, 429, {
      ...cors,
      "Retry-After": String(retryAfter ?? RATE_LIMIT_PERIOD_SECONDS),
    })
  }

  const contentType = request.headers.get("Content-Type") || ""

  let imageData: string
  let mimeType: string

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData()
    const file = formData.get("file") as File | null
    if (!file) {
      return json({ error: "No file provided" }, 400, cors)
    }
    if (file.size > MAX_FILE_SIZE) {
      return json({ error: "File too large (max 10MB)" }, 413, cors)
    }
    const bytes = await file.arrayBuffer()
    mimeType = file.type
    imageData = arrayBufferToBase64(bytes)
  } else {
    if (!contentType.startsWith("image/")) {
      return json({ error: "Content-Type must be an image type" }, 400, cors)
    }
    const bytes = await request.arrayBuffer()
    if (bytes.byteLength > MAX_FILE_SIZE) {
      return json({ error: "File too large (max 10MB)" }, 413, cors)
    }
    mimeType = contentType
    imageData = arrayBufferToBase64(bytes)
  }

  const geminiKeys = splitKeys(env.GEMINI_API_KEYS, env.GEMINI_API_KEY)
  const openAiKeys = splitKeys(env.OPENAI_API_KEYS, env.OPENAI_API_KEY)

  if (geminiKeys.length === 0 && openAiKeys.length === 0) {
    return json({ error: "Server configuration error" }, 500, cors)
  }

  let lastError = ""
  let retryable = false

  for (const apiKey of geminiKeys) {
    const result = await tryGemini(apiKey, mimeType, imageData)
    if (result.text) {
      return json({ text: result.text }, 200, cors)
    }
    if (result.retryable) retryable = true
    lastError = result.error ?? ""
  }

  // Fall back to OpenAI for rate limits (429), provider outages (5xx), and network errors
  if (openAiKeys.length > 0 && (geminiKeys.length === 0 || retryable)) {
    for (const apiKey of openAiKeys) {
      const result = await tryOpenAI(apiKey, mimeType, imageData)
      if (result.text) {
        return json({ text: result.text }, 200, cors)
      }
      lastError = result.error ?? ""
    }
  }

  return json({ error: "OCR service error", detail: lastError }, 502, cors)
}

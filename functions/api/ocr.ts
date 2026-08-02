import OpenAI from "openai"
import { getCorsHeaders, json } from "./utils/cors"
import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { reserveBudget, releaseBudget, settleBudget, getBudgetRetryAfter } from "./utils/budget"
import type { BudgetReservation } from "./utils/budget"
import type { Logger } from "./utils/logger"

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
  usage?: number
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function isPdf(mimeType: string): boolean {
  return mimeType === "application/pdf"
}

function isSupportedMime(mimeType: string): boolean {
  return mimeType.startsWith("image/") || isPdf(mimeType)
}

const MAX_FILE_SIZE = 10 * 1024 * 1024
const RATE_LIMIT = 30
const RATE_LIMIT_PERIOD_SECONDS = 60
const MAX_TEXT_CHARS = 30_000
const GEMINI_MODEL = "gemini-3.1-flash-lite"
const FALLBACK_MODEL = "gpt-5.4-nano"
const IMAGE_PROMPT = "Extract all text if present, otherwise briefly describe the image. Be concise."
const PDF_PROMPT = "Extract all text from this document. If pages contain figures or diagrams without text, briefly describe them. Be concise."
const IMAGE_MAX_TOKENS = 300
const PDF_MAX_TOKENS = 8192
// Token-budget reservations for the OpenAI fallback — settled against actual
// usage after the call. Estimates carry a small margin over max output tokens.
const OCR_ESTIMATE_IMAGE = 400
const OCR_ESTIMATE_PDF = 9_000

function splitKeys(value: string | undefined, single: string | undefined): string[] {
  return typeof value === "string"
    ? value.split(",").map((k) => k.trim()).filter(Boolean)
    : single ? [single] : []
}

async function tryGemini(apiKey: string, mimeType: string, imageData: string, prompt: string): Promise<VisionResult> {
  try {
    const body: Record<string, unknown> = {
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: imageData } },
          ],
        },
      ],
    }
    if (isPdf(mimeType)) {
      body.generationConfig = { maxOutputTokens: PDF_MAX_TOKENS }
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    )

    if (!res.ok) {
      const bodyText = await res.text()
      return { retryable: res.status === 429 || res.status >= 500, error: bodyText }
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

async function tryOpenAI(apiKey: string, mimeType: string, imageData: string, prompt: string): Promise<VisionResult> {
  try {
    const isPdfFile = isPdf(mimeType)
    const userContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] = isPdfFile
      ? [
          { type: "file", file: { file_data: `data:application/pdf;base64,${imageData}`, filename: "document.pdf" } },
          { type: "text", text: "Analyze this document." },
        ]
      : [
          { type: "text", text: "Analyze this image." },
          { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageData}` } },
        ]

    const openai = new OpenAI({ apiKey })
    const completion = await openai.chat.completions.create({
      model: FALLBACK_MODEL,
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: userContent },
      ],
      max_tokens: isPdfFile ? PDF_MAX_TOKENS : IMAGE_MAX_TOKENS,
      temperature: 0.2,
    })
    const extracted = completion.choices[0]?.message?.content?.trim() ?? ""
    return { text: extracted, usage: completion.usage?.total_tokens }
  } catch (err) {
    return { retryable: true, error: err instanceof Error ? err.message : String(err) }
  }
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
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

  // This endpoint requires authentication, so throttle by account rather than
  // IP: shared NAT/campus/corporate IPs shouldn't let one user rate-limit
  // everyone behind the same address.
  const rateKey = session.user.id || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, rateKey, RATE_LIMIT, RATE_LIMIT_PERIOD_SECONDS, "ocr")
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
    mimeType = contentType.split(";")[0].trim()
    if (!isSupportedMime(mimeType)) {
      return json({ error: "Content-Type must be an image or PDF" }, 400, cors)
    }
    const contentLength = Number(request.headers.get("Content-Length") ?? 0)
    if (contentLength > MAX_FILE_SIZE) {
      return json({ error: "File too large (max 10MB)" }, 413, cors)
    }
    const bytes = await request.arrayBuffer()
    if (bytes.byteLength > MAX_FILE_SIZE) {
      return json({ error: "File too large (max 10MB)" }, 413, cors)
    }
    imageData = arrayBufferToBase64(bytes)
  }

  if (!isSupportedMime(mimeType)) {
    return json({ error: "Content-Type must be an image or PDF" }, 400, cors)
  }

  const geminiKeys = splitKeys(env.GEMINI_API_KEYS, env.GEMINI_API_KEY)
  const openAiKeys = splitKeys(env.OPENAI_API_KEYS, env.OPENAI_API_KEY)

  if (geminiKeys.length === 0 && openAiKeys.length === 0) {
    return json({ error: "Server configuration error" }, 500, cors)
  }

  const prompt = isPdf(mimeType) ? PDF_PROMPT : IMAGE_PROMPT

  let lastError = ""
  let retryable = false

  for (const apiKey of geminiKeys) {
    const result = await tryGemini(apiKey, mimeType, imageData, prompt)
    if (result.text) {
      return json({ text: result.text.slice(0, MAX_TEXT_CHARS) }, 200, cors)
    }
    if (result.retryable) retryable = true
    lastError = result.error ?? ""
  }

  // Fall back to OpenAI for rate limits (429), provider outages (5xx), and network errors.
  // OpenAI usage is charged to the user's token budget; Gemini OCR stays free.
  if (openAiKeys.length > 0 && (geminiKeys.length === 0 || retryable)) {
    const userId = session.user.id
    const userPlan = session.user.plan || "free"
    const estimate = isPdf(mimeType) ? OCR_ESTIMATE_PDF : OCR_ESTIMATE_IMAGE

    let reservation: BudgetReservation
    try {
      reservation = await reserveBudget(env, userPlan, userId, estimate)
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      logger.error("OCR budget reservation failed", { error })
      return json({ error: "OCR service error", detail: error }, 500, cors)
    }

    if (reservation.failure) {
      const premiumPaidFallback = userPlan === "premium"
        && reservation.failure === "total"
        && reservation.userReserved
      if (!premiumPaidFallback) {
        await releaseBudget(env, reservation, userPlan, userId).catch(() => {})
        const weekly = reservation.failure === "user-weekly"
        const retryAfter = getBudgetRetryAfter(userPlan, weekly)
        const reason = reservation.failure === "user" || weekly
          ? userPlan === "free" ? "user_limit_free" : "user_limit_premium"
          : "high_demand"
        const message = reason === "user_limit_free"
          ? "You've reached your AI limit. Your daily limit resets at midnight; your weekly limit resets on Monday."
          : reason === "user_limit_premium"
            ? "You've reached your AI limit. Daily usage resets at midnight; the weekly limit resets on Monday."
            : "AI is unavailable for today because of high usage. Please try again later."
        return json({ error: "BUDGET_EXHAUSTED", reason, message, retryAfter }, 402, {
          ...cors,
          "Retry-After": String(retryAfter),
        })
      }
    }

    const skipTotalSettlement = userPlan === "premium"
      && reservation.failure === "total"
      && reservation.userReserved

    for (const apiKey of openAiKeys) {
      const result = await tryOpenAI(apiKey, mimeType, imageData, prompt)
      if (result.text) {
        await settleBudget(env, userPlan, userId, estimate, result.usage ?? estimate, { skipTotal: skipTotalSettlement })
          .catch((err: unknown) => {
            logger.warn("OCR budget settle failed", { error: err instanceof Error ? err.message : String(err) })
          })
        return json({ text: result.text.slice(0, MAX_TEXT_CHARS) }, 200, cors)
      }
      lastError = result.error ?? ""
    }

    // No OpenAI key produced text — roll back the reservation entirely
    await releaseBudget(env, reservation, userPlan, userId).catch(() => {})
  }

  return json({ error: "OCR service error", detail: lastError }, 502, cors)
}

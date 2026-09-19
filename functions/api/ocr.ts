import OpenAI from "openai"
import { getCorsHeaders, json } from "./utils/response"
import { getSessionUser } from "./utils/auth"
import { isRateLimited } from "./utils/rate-limit"
import { reserveBudget, releaseBudget, settleBudget, getBudgetRetryAfter } from "./utils/budget"
import type { BudgetReservation } from "./utils/budget"
import { extractJson } from "./utils/structured-ai"
import { parseImportItems, IMPORT_BLOCKS_JSON_SCHEMA, type ImportItem } from "@/lib/import-model"
import type { Logger } from "./utils/logger"
import type { AiEnv, ApiEnv } from "./types/environment"
import { getLogger } from "./types/context"

type Env = ApiEnv & AiEnv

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
const OCR_ESTIMATE_BLOCKS = 12_000

/**
 * Blocks mode prompt: reconstruct the page as an import-model JSON array.
 * The client stamps page numbers and engine; the model only describes kinds.
 */
const BLOCKS_PROMPT = `You are a document reconstruction engine. Analyze the page image and return ONLY a JSON array describing its structure. Each element is an object with a "kind" field. Supported kinds:

- {"kind":"heading","level":1,"text":"..."} — a section heading. "level" is 1 for the largest titles, up to 6 for the smallest.
- {"kind":"paragraph","text":"..."} — normal prose. Plain text, no markdown syntax.
- {"kind":"list","ordered":true,"start":3,"items":["...","..."]} — a bullet (ordered:false) or numbered (ordered:true) list. Always include "start" (use 1 when there is no printed start number). One list block per contiguous run.
- {"kind":"table","headers":["..."],"rows":[["...","..."]]} — a table. Always include "headers" (use [] if there is no header row); every row must have exactly the same number of cells. Extract cell text faithfully.
- {"kind":"math","expression":"...","display":true} — an equation, written as a single-line LaTeX expression (e.g. \\frac{a}{b}, x^2, \\int_0^1 x\\,dx). Never use multi-line environments (align, cases, split) or "\\\\" row breaks.
- {"kind":"code","code":"...","language":"python"} — a code listing. Always include "language" (use an empty string when unknown).
- {"kind":"blockquote","text":"..."} — a quoted passage.
- {"kind":"hr"} — a horizontal rule.

Rules:
- Extract ALL text faithfully, in reading order, exactly as written.
- Preserve heading hierarchy using "level".
- Do not invent content, headings, or rows.
- A page with no content returns an empty array.
- Respond with ONLY the JSON array — no markdown fences, no labels, no explanations.`

function splitKeys(value: string | undefined, single: string | undefined): string[] {
  return typeof value === "string"
    ? value.split(",").map((k) => k.trim()).filter(Boolean)
    : single ? [single] : []
}

async function tryGemini(
  apiKey: string,
  mimeType: string,
  imageData: string,
  prompt: string,
  structured?: StructuredProviderOptions,
): Promise<VisionResult> {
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
    if (structured) {
      body.generationConfig = {
        ...body.generationConfig as Record<string, unknown> | undefined,
        maxOutputTokens: isPdf(mimeType) ? PDF_MAX_TOKENS : IMAGE_MAX_TOKENS,
        responseMimeType: "application/json",
        responseJsonSchema: structured.schema,
      }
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

async function tryOpenAI(
  apiKey: string,
  mimeType: string,
  imageData: string,
  prompt: string,
  structured?: StructuredProviderOptions,
): Promise<VisionResult> {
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
      ...(structured ? {
        response_format: {
          type: "json_schema",
          json_schema: {
            name: structured.name,
            strict: true,
            schema: structured.schema,
          },
        },
      } : {}),
    })
    const extracted = completion.choices[0]?.message?.content?.trim() ?? ""
    return { text: extracted, usage: completion.usage?.total_tokens }
  } catch (err) {
    return { retryable: true, error: err instanceof Error ? err.message : String(err) }
  }
}

const MAX_BLOCKS_ATTEMPTS = 2

interface StructuredProviderOptions {
  name: string
  schema: Record<string, unknown>
}

/**
 * Validate a blocks-mode model response. Image/pagebreak kinds are rejected:
 * the vision engine cannot crop figures, and page breaks are synthesized by
 * the mapper from page numbers.
 */
function parseBlocksOutput(raw: string): { ok: true; items: ImportItem[] } | { ok: false; error: string } {
  const value = extractJson(raw)
  if (value === null) {
    return { ok: false, error: "the AI response was not valid JSON" }
  }
  const parsed = parseImportItems(value)
  if (!parsed.ok) return { ok: false, error: parsed.error }
  if (parsed.items.some((i) => i.kind === "image" || i.kind === "pagebreak")) {
    return { ok: false, error: "the AI response contained unsupported block kinds" }
  }
  return { ok: true, items: parsed.items }
}

/**
 * Blocks mode: per-page structured reconstruction. Mirrors the text-mode
 * flow — Gemini first, then a budgeted OpenAI fallback — but parses and
 * validates the response as an import model, retrying once with feedback.
 */
async function handleBlocksMode(
  env: Env,
  logger: Logger,
  sessionUser: { user: { id: string; plan?: string } },
  mimeType: string,
  imageData: string,
  cors: Record<string, string>,
): Promise<Response> {
  const geminiKeys = splitKeys(env.GEMINI_API_KEYS, env.GEMINI_API_KEY)
  const openAiKeys = splitKeys(env.OPENAI_API_KEYS, env.OPENAI_API_KEY)

  if (geminiKeys.length === 0 && openAiKeys.length === 0) {
    return json({ error: "Server configuration error" }, 500, cors)
  }

  const userId = sessionUser.user.id
  const userPlan = sessionUser.user.plan || "free"

  let lastError = ""
  let attemptPrompt = BLOCKS_PROMPT
  let usedOpenAi = false

  for (let attempt = 1; attempt <= MAX_BLOCKS_ATTEMPTS; attempt++) {
    let retryable = false
    let producedText = ""
    let geminiOk = false

    for (const apiKey of geminiKeys) {
      const result = await tryGemini(apiKey, mimeType, imageData, attemptPrompt, {
        name: "underleaf_import_blocks",
        schema: IMPORT_BLOCKS_JSON_SCHEMA,
      })
      if (result.text) {
        producedText = result.text
        geminiOk = true
        break
      }
      if (result.retryable) retryable = true
      lastError = result.error ?? ""
    }

    if (producedText && !usedOpenAi) {
      const parsed = parseBlocksOutput(producedText)
      if (parsed.ok) return json({ items: parsed.items }, 200, cors)
      lastError = parsed.error
    }

    // OpenAI fallback: no Gemini keys, Gemini failed, or Gemini produced
    // output that failed validation.
    if (openAiKeys.length > 0 && (geminiKeys.length === 0 || retryable || (geminiOk && !usedOpenAi))) {
      let reservation: BudgetReservation
      try {
        reservation = await reserveBudget(env, userPlan, userId, OCR_ESTIMATE_BLOCKS)
      } catch (err) {
        logger.error("OCR budget reservation failed", { error: err })
        return json({ error: "OCR service error", detail: err instanceof Error ? err.message : String(err) }, 500, cors)
      }

      if (reservation.failure) {
        const premiumPaidFallback = userPlan === "premium"
          && reservation.failure === "total"
          && reservation.userReserved
        if (!premiumPaidFallback) {
          await releaseBudget(env, reservation, userPlan, userId, OCR_ESTIMATE_BLOCKS).catch(() => {})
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
        const result = await tryOpenAI(apiKey, mimeType, imageData, attemptPrompt, {
          name: "underleaf_import_blocks",
          schema: IMPORT_BLOCKS_JSON_SCHEMA,
        })
        if (result.text) {
          producedText = result.text
          usedOpenAi = true
          break
        }
        lastError = result.error ?? ""
      }

      if (producedText && usedOpenAi) {
        const parsed = parseBlocksOutput(producedText)
        if (parsed.ok) {
          await settleBudget(env, userPlan, userId, OCR_ESTIMATE_BLOCKS, undefined, { skipTotal: skipTotalSettlement })
            .catch((err: unknown) => {
              logger.warn("OCR budget settle failed", { error: err })
            })
          return json({ items: parsed.items }, 200, cors)
        }
        lastError = parsed.error
        // Release the reservation on invalid output — retried via Gemini.
        await releaseBudget(env, reservation, userPlan, userId, OCR_ESTIMATE_BLOCKS).catch(() => {})
        usedOpenAi = false
      } else {
        await releaseBudget(env, reservation, userPlan, userId, OCR_ESTIMATE_BLOCKS).catch(() => {})
      }
    }

    if (lastError) {
      attemptPrompt = `${BLOCKS_PROMPT}\n\nYour previous response was rejected: ${lastError}. Return ONLY a valid JSON array of blocks matching the schema.`
    }
  }

  return json({ error: "AI returned invalid block data", detail: lastError }, 422, cors)
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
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
  let mode = "text"

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData
    try {
      formData = await request.formData()
    } catch {
      return json({ error: "Invalid multipart form data" }, 400, cors)
    }
    const file = formData.get("file")
    if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
      return json({ error: "No file provided" }, 400, cors)
    }
    if (file.size > MAX_FILE_SIZE) {
      return json({ error: "File too large (max 10MB)" }, 413, cors)
    }
    mimeType = file.type.split(";", 1)[0].trim().toLowerCase()
    if (!isSupportedMime(mimeType)) {
      return json({ error: "Content-Type must be an image or PDF" }, 400, cors)
    }
    const modeField = formData.get("mode")
    if (typeof modeField === "string" && modeField === "blocks") mode = "blocks"
    const bytes = await file.arrayBuffer()
    imageData = arrayBufferToBase64(bytes)
  } else {
    mimeType = contentType.split(";")[0].trim()
    if (!isSupportedMime(mimeType)) {
      return json({ error: "Content-Type must be an image or PDF" }, 400, cors)
    }
    const modeHeader = request.headers.get("x-mode")
    if (modeHeader === "blocks") mode = "blocks"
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

  if (mode === "blocks") {
    return handleBlocksMode(env, logger, session, mimeType, imageData, cors)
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
      logger.error("OCR budget reservation failed", { error: err })
      return json({ error: "OCR service error", detail: error }, 500, cors)
    }

    if (reservation.failure) {
      const premiumPaidFallback = userPlan === "premium"
        && reservation.failure === "total"
        && reservation.userReserved
      if (!premiumPaidFallback) {
        await releaseBudget(env, reservation, userPlan, userId, estimate).catch(() => {})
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
            logger.warn("OCR budget settle failed", { error: err })
          })
        return json({ text: result.text.slice(0, MAX_TEXT_CHARS) }, 200, cors)
      }
      lastError = result.error ?? ""
    }

    // No OpenAI key produced text — roll back the reservation entirely
    await releaseBudget(env, reservation, userPlan, userId, estimate).catch(() => {})
  }

  return json({ error: "OCR service error", detail: lastError }, 502, cors)
}

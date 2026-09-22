import ky from "ky"
import { z } from "zod"
import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"

const OCR_MAX_RETRIES = 2
const OCR_BASE_DELAY_MS = 1_000
const OCR_MAX_RETRY_DELAY_MS = 10_000

/**
 * The OCR endpoint is the one place where we retry uploads.  Ky owns the
 * network/error handling so image and PDF import cannot gradually diverge in
 * their backoff policy.
 */
const ocrClient = ky.create({
  credentials: "same-origin",
  // Resolve fetch at request time. Tests and the desktop shell both replace the
  // global implementation after this module has loaded.
  fetch: (input, init) => globalThis.fetch(input, init),
  retry: {
    limit: OCR_MAX_RETRIES,
    methods: ["post"],
    statusCodes: [429, 500, 502, 503, 504],
    afterStatusCodes: [429, 503],
    maxRetryAfter: OCR_MAX_RETRY_DELAY_MS,
    backoffLimit: OCR_MAX_RETRY_DELAY_MS,
    delay: (attempt) => Math.min(OCR_BASE_DELAY_MS * 2 ** (attempt - 1), OCR_MAX_RETRY_DELAY_MS),
    // Fetch can reject with implementation-specific Error subclasses.  The
    // endpoint still needs the same bounded retry behavior it had before Ky.
    shouldRetry: ({ error }) => "response" in error ? undefined : true,
  },
})

export interface OcrRequestOptions {
  mode?: "blocks"
  signal?: AbortSignal
}

export const ocrTextResponseSchema = z.object({ text: z.string().optional() }).passthrough()
export const ocrBlocksResponseSchema = z.object({ items: z.unknown().optional() }).passthrough()

/** Returns null for a rejected request, malformed JSON, or a non-2xx response. */
export async function postOcr<T>(
  file: Blob,
  schema: z.ZodType<T>,
  options: OcrRequestOptions = {},
): Promise<T | null> {
  const formData = new FormData()
  const filename = file instanceof File && file.name ? file.name : "page.png"
  formData.append("file", file, filename)
  if (options.mode) formData.append("mode", options.mode)

  try {
    const response = await ocrClient.post(getApiUrl("/api/ocr"), {
      body: formData,
      signal: options.signal,
      credentials: isDesktop() ? "include" : "same-origin",
    })
    const body: unknown = await response.json()
    const parsed = schema.safeParse(body)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

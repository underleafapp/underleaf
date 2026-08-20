export const AGENT_MAX_RETRIES = 2
export const MAX_RETRY_DELAY_S = 15
export const DEFAULT_RETRY_DELAY_S = 2

/**
 * SSE `error` event messages worth retrying automatically. These mean the
 * provider was temporarily unavailable — a fresh attempt may succeed.
 * Rate-limit errors keep their manual countdown dialog instead.
 */
export function isTransientSseError(message: string): boolean {
  return message === "MODEL_UNAVAILABLE" || message === "MODEL_TIMEOUT"
}

export function parseRetryAfter(headers: Headers | undefined): number | null {
  const raw = headers?.get("retry-after")?.trim()
  if (!raw) return null

  if (/^\d+$/.test(raw)) {
    const seconds = Number(raw)
    return Number.isSafeInteger(seconds) ? seconds : null
  }

  const date = Date.parse(raw)
  if (!Number.isNaN(date)) return Math.max(1, Math.ceil((date - Date.now()) / 1000))
  return null
}

export function capRetryDelay(seconds: number): number {
  if (Number.isNaN(seconds)) return 1
  return Math.min(Math.max(1, Math.round(seconds)), MAX_RETRY_DELAY_S)
}

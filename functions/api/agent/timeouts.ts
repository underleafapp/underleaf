import { createAgentAbortError } from "./model-errors"

// A provider request that produces no data (silence) for this long is treated
// as a transient failure: rotate keys / fall back instead of hanging the turn.
export const STREAM_SILENCE_TIMEOUT_MS = 90_000
// Auxiliary verification calls get a shorter hard cap.
export const AUX_CALL_TIMEOUT_MS = 45_000

// Error surfaced when a per-call silence deadline fires while the overall
// turn is still healthy. `status: 524` reuses the Cloudflare-edge transient
// classification so callers rotate keys / fall back to another candidate.
export function createTimeoutError(): Error & { status: number; name: string } {
  const err = new Error("MODEL_TIMEOUT") as Error & { status: number; name: string }
  err.name = "MODEL_TIMEOUT"
  err.status = 524
  return err
}

export interface CallSignal {
  signal: AbortSignal
  reset: () => void
  cleanup: () => void
}

/** Abort when the parent aborts or the provider stays silent for `silenceMs`. */
export function createCallSignal(parent: AbortSignal | undefined, silenceMs: number): CallSignal {
  if (parent?.aborted) return { signal: parent, reset: () => {}, cleanup: () => {} }
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  parent?.addEventListener("abort", onAbort, { once: true })
  let timer: ReturnType<typeof setTimeout>
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(onAbort, silenceMs)
  }
  arm()
  return {
    signal: controller.signal,
    reset: arm,
    cleanup: () => {
      clearTimeout(timer)
      parent?.removeEventListener("abort", onAbort)
    },
  }
}

/** Race an SDK promise against the auxiliary deadline and parent cancellation. */
export function withAuxTimeout<T>(promise: Promise<T>, parent?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (parent?.aborted) {
      void promise.catch(() => undefined)
      reject(createAgentAbortError())
      return
    }
    const onAbort = () => reject(createAgentAbortError())
    parent?.addEventListener("abort", onAbort, { once: true })
    const timer = setTimeout(() => reject(createTimeoutError()), AUX_CALL_TIMEOUT_MS)
    promise.then(
      (value) => {
        clearTimeout(timer)
        parent?.removeEventListener("abort", onAbort)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        parent?.removeEventListener("abort", onAbort)
        reject(error)
      },
    )
  })
}

/** Race SDK calls that cannot reliably accept an AbortSignal (notably Gemini). */
export function withParentAbort<T>(promise: Promise<T>, parent?: AbortSignal): Promise<T> {
  if (!parent) return promise
  return new Promise<T>((resolve, reject) => {
    if (parent.aborted) {
      void promise.catch(() => undefined)
      reject(createAgentAbortError())
      return
    }
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      reject(createAgentAbortError())
    }
    parent.addEventListener("abort", onAbort, { once: true })
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        parent.removeEventListener("abort", onAbort)
        resolve(value)
      },
      (error) => {
        if (settled) return
        settled = true
        parent.removeEventListener("abort", onAbort)
        reject(error)
      },
    )
  })
}

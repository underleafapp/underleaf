const IDLE_WARMUP_TIMEOUT_MS = 3_000
const FALLBACK_WARMUP_DELAY_MS = 1_500

type IdleWindow = Window & typeof globalThis

/**
 * Start loading the isolated Typst compiler once the editor has had an idle
 * turn to become interactive. The worker and WASM stay off the editor's
 * render path, and the dynamic import keeps export/Typst code out of the
 * initial editor chunk.
 *
 * The returned disposer cancels a pending idle callback/timer and aborts the
 * RPC if the document editor is unmounted before warm-up completes. Warm-up
 * errors are intentionally ignored here; the first preview compile remains
 * responsible for presenting an actionable engine error to the user.
 */
export function scheduleTypstWorkerWarmup(): () => void {
  if (typeof window === "undefined") return () => {}

  const browserWindow = window as IdleWindow
  const controller = new AbortController()
  let disposed = false
  let idleHandle: number | undefined
  let usesIdleCallback = false

  const warm = () => {
    if (disposed) return
    void import("./worker-client")
      .then(({ warmTypstWorker }) => {
        if (disposed) return
        return warmTypstWorker(controller.signal)
      })
      .catch(() => undefined)
  }

  if (typeof browserWindow.requestIdleCallback === "function") {
    usesIdleCallback = true
    idleHandle = browserWindow.requestIdleCallback(warm, { timeout: IDLE_WARMUP_TIMEOUT_MS })
  } else {
    idleHandle = browserWindow.setTimeout(warm, FALLBACK_WARMUP_DELAY_MS)
  }

  return () => {
    disposed = true
    controller.abort()
    if (idleHandle === undefined) return
    if (usesIdleCallback && typeof browserWindow.cancelIdleCallback === "function") {
      browserWindow.cancelIdleCallback(idleHandle)
    } else if (!usesIdleCallback) {
      browserWindow.clearTimeout(idleHandle)
    }
  }
}

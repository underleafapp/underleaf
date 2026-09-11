/**
 * Serializes asynchronous work by key while allowing unrelated keys to run in
 * parallel.  Each operation receives an AbortSignal; aborting a queued item
 * skips it, while aborting an in-flight item is cooperative (the operation must
 * observe the signal).
 */
export interface KeyedOperationOptions {
  signal?: AbortSignal
}

export interface KeyedOperationDiagnostic<K> {
  key: K
  queued: number
  running: boolean
}

function abortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason
  if (typeof DOMException !== "undefined") return new DOMException("Operation aborted", "AbortError")
  const error = new Error("Operation aborted")
  error.name = "AbortError"
  return error
}

function aborted(signal: AbortSignal): Error | undefined {
  return signal.aborted ? abortError(signal.reason) : undefined
}

/** A keyed promise tail with deterministic cleanup and cooperative cancellation. */
export class KeyedOperationQueue<K> {
  private readonly tails = new Map<K, Promise<void>>()
  private readonly pending = new Map<K, number>()
  private readonly running = new Set<K>()
  private readonly controllers = new Map<K, Set<AbortController>>()

  enqueue<T>(
    key: K,
    operation: (signal: AbortSignal) => Promise<T> | T,
    options: KeyedOperationOptions = {},
  ): Promise<T> {
    const controller = new AbortController()
    const externalSignal = options.signal
    const abortFromExternal = () => controller.abort(externalSignal?.reason)
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort(externalSignal.reason)
      else externalSignal.addEventListener("abort", abortFromExternal, { once: true })
    }

    const controllers = this.controllers.get(key) ?? new Set<AbortController>()
    controllers.add(controller)
    this.controllers.set(key, controllers)
    this.pending.set(key, (this.pending.get(key) ?? 0) + 1)

    const previous = this.tails.get(key) ?? Promise.resolve()
    const result = previous.then(async () => {
      const pending = (this.pending.get(key) ?? 1) - 1
      if (pending > 0) this.pending.set(key, pending)
      else this.pending.delete(key)
      this.running.add(key)
      try {
        const error = aborted(controller.signal)
        if (error) throw error
        return await operation(controller.signal)
      } finally {
        this.running.delete(key)
        controllers.delete(controller)
        if (controllers.size === 0) this.controllers.delete(key)
        externalSignal?.removeEventListener("abort", abortFromExternal)
      }
    })

    // Always resolve the tail so a rejected operation does not strand later
    // work for the same key.  The caller still receives the original result.
    const tail = result.then(() => undefined, () => undefined)
    this.tails.set(key, tail)
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key)
    })
    return result
  }

  /** Requests cancellation for queued and in-flight operations for a key. */
  cancel(key: K, reason = "Operation cancelled"): number {
    const controllers = this.controllers.get(key)
    if (!controllers) return 0
    let count = 0
    for (const controller of controllers) {
      if (!controller.signal.aborted) {
        controller.abort(reason)
        count += 1
      }
    }
    return count
  }

  get size(): number {
    return this.tails.size
  }

  diagnostics(): KeyedOperationDiagnostic<K>[] {
    const keys = new Set([...this.tails.keys(), ...this.pending.keys(), ...this.running])
    return [...keys]
      .map((key) => ({
        key,
        queued: this.pending.get(key) ?? 0,
        running: this.running.has(key),
      }))
      .filter((entry) => entry.queued > 0 || entry.running)
  }
}

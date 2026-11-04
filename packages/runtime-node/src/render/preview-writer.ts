import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"

export interface PreviewState {
  path: string
  /** Last render failure; cleared by the next success. A failed render never fails a write. */
  error?: string
  updatedAt?: string
}

/** `report.underleaf` → `report.pdf`, beside the document. */
export function previewPathFor(documentPath: string): string {
  return documentPath.replace(/\.underleaf$/i, "") + ".pdf"
}

/**
 * Keep a PDF beside each local document up to date. Renders are debounced,
 * a newer edit cancels a render in progress, and the PDF is replaced
 * atomically so viewers never read a partial file.
 */
export function createPreviewWriter(runtime: Pick<UnderleafAgentRuntime, "render" | "jobs">, options: { debounceMs?: number; outputPath?: (documentPath: string) => string } = {}) {
  const debounceMs = options.debounceMs ?? 1000
  const outputFor = options.outputPath ?? previewPathFor
  const states = new Map<string, PreviewState>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const running = new Map<string, { controller: AbortController; jobId?: string }>()
  let closed = false

  async function render(documentPath: string): Promise<void> {
    const previous = running.get(documentPath)
    if (previous) {
      previous.controller.abort()
      if (previous.jobId) await runtime.jobs.cancel({ jobId: previous.jobId }).catch(() => undefined)
    }
    const current: { controller: AbortController; jobId?: string } = { controller: new AbortController() }
    running.set(documentPath, current)
    const state = states.get(documentPath) ?? { path: outputFor(documentPath) }
    states.set(documentPath, state)
    try {
      const started = await runtime.render.start({ target: { kind: "local", path: documentPath }, format: "pdf" }, { signal: current.controller.signal, attached: true })
      current.jobId = started.jobId
      const completed = await runtime.jobs.wait({ jobId: started.jobId, timeoutMs: 5 * 60_000 }, current.controller.signal)
      if (current.controller.signal.aborted) return
      const artifact = completed.artifacts[0]
      if (completed.status !== "succeeded" || !artifact) {
        state.error = completed.diagnostics.find((diagnostic) => diagnostic.severity === "error")?.message ?? `The preview render ${completed.status}.`
        return
      }
      await runtime.jobs.writeArtifact({ artifactId: artifact.id, destinationPath: state.path, overwrite: true }, current.controller.signal)
      delete state.error
      state.updatedAt = new Date().toISOString()
    } catch (error) {
      if (!current.controller.signal.aborted) state.error = error instanceof Error ? error.message : String(error)
    } finally {
      if (running.get(documentPath) === current) running.delete(documentPath)
    }
  }

  return {
    /** Schedule a re-render and return where the preview is written. */
    schedule(documentPath: string): PreviewState {
      const state = states.get(documentPath) ?? { path: outputFor(documentPath) }
      states.set(documentPath, state)
      if (closed) return state
      clearTimeout(timers.get(documentPath))
      timers.set(documentPath, setTimeout(() => {
        timers.delete(documentPath)
        void render(documentPath)
      }, debounceMs))
      return { ...state }
    },
    /** Render now and wait; used by `render --watch`. */
    renderNow: (documentPath: string) => render(documentPath).then(() => ({ ...(states.get(documentPath) ?? { path: outputFor(documentPath) }) })),
    state: (documentPath: string) => states.get(documentPath),
    close(): void {
      closed = true
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      for (const job of running.values()) job.controller.abort()
    },
  }
}

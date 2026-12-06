import { readFile, rm } from "node:fs/promises"
import path from "node:path"
import { isPlaceholderTitle } from "@underleaf/document-core/title-sync"
import { fileNameForTitle } from "../documents/file-name"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { countPdfPages } from "./pages"

export interface PreviewState {
  path: string
  /** Last render failure; cleared by the next success. A failed render never fails a write. */
  error?: string
  updatedAt?: string
  /** Pages in the last rendered PDF. */
  pages?: number
  /** Warnings from the last render (layout overflow, a resume past one page): only a print shows these. */
  warnings?: { code: string; severity: "warning" | "error" | "info"; message: string; path?: readonly string[] }[]
}

/** One render attempt finished or started; the live preview server listens to these. */
export interface PreviewEvent {
  documentPath: string
  phase: "rendering" | "rendered" | "failed"
  state: PreviewState
}

/** `report.underleaf` → `report.pdf`, beside the document. */
export function previewPathFor(documentPath: string): string {
  return documentPath.replace(/\.underleaf$/i, "") + ".pdf"
}

/**
 * `report.underleaf` titled "Q3 Report" → `Q3 Report.pdf`: the PDF is named
 * after the document's title, not after a file that kept its first name
 * ("Untitled 22") while the editor had it open. A file with no real title
 * keeps its own name.
 */
export async function previewPathForTitle(documentPath: string): Promise<string> {
  try {
    const title = (JSON.parse(await readFile(documentPath, "utf8")) as { title?: unknown }).title
    if (typeof title === "string" && title.trim() && !isPlaceholderTitle(title)) return path.join(path.dirname(documentPath), `${fileNameForTitle(title)}.pdf`)
  } catch { /* an unreadable file keeps its own name */ }
  return previewPathFor(documentPath)
}

/**
 * Keep a PDF beside each local document up to date. Renders are debounced,
 * a newer edit cancels a render in progress, and the PDF is replaced
 * atomically so viewers never read a partial file.
 */
export function createPreviewWriter(runtime: Pick<UnderleafAgentRuntime, "render" | "jobs">, options: { debounceMs?: number; outputPath?: (documentPath: string) => string | Promise<string> } = {}) {
  const debounceMs = options.debounceMs ?? 1000
  const outputFor = options.outputPath ?? previewPathForTitle
  const states = new Map<string, PreviewState>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const running = new Map<string, { controller: AbortController; jobId?: string }>()
  const listeners = new Set<(event: PreviewEvent) => void>()
  let closed = false

  function emit(documentPath: string, phase: PreviewEvent["phase"], state: PreviewState): void {
    for (const listener of listeners) {
      try { listener({ documentPath, phase, state: { ...state } }) } catch { /* a listener never breaks rendering */ }
    }
  }

  async function render(documentPath: string): Promise<void> {
    const previous = running.get(documentPath)
    if (previous) {
      previous.controller.abort()
      if (previous.jobId) await runtime.jobs.cancel({ jobId: previous.jobId }).catch(() => undefined)
    }
    const current: { controller: AbortController; jobId?: string } = { controller: new AbortController() }
    running.set(documentPath, current)
    const state = states.get(documentPath) ?? { path: previewPathFor(documentPath) }
    states.set(documentPath, state)
    const named = await outputFor(documentPath)
    if (named !== state.path) {
      // The document was retitled: the old copy would only linger beside it.
      if (state.updatedAt) await rm(state.path, { force: true }).catch(() => undefined)
      state.path = named
    }
    emit(documentPath, "rendering", state)
    try {
      const started = await runtime.render.start({ target: { kind: "local", path: documentPath }, format: "pdf" }, { signal: current.controller.signal, attached: true })
      current.jobId = started.jobId
      const completed = await runtime.jobs.wait({ jobId: started.jobId, timeoutMs: 5 * 60_000 }, current.controller.signal)
      if (current.controller.signal.aborted) return
      const artifact = completed.artifacts[0]
      if (completed.status !== "succeeded" || !artifact) {
        state.error = completed.diagnostics.find((diagnostic) => diagnostic.severity === "error")?.message ?? `The preview render ${completed.status}.`
        emit(documentPath, "failed", state)
        return
      }
      await runtime.jobs.writeArtifact({ artifactId: artifact.id, destinationPath: state.path, overwrite: true }, current.controller.signal)
      delete state.error
      state.pages = await readFile(state.path).then((bytes) => countPdfPages(bytes), () => undefined)
      state.warnings = completed.diagnostics.filter((diagnostic) => diagnostic.severity !== "info").map((diagnostic) => ({
        code: diagnostic.code, severity: diagnostic.severity, message: diagnostic.message, ...(diagnostic.path ? { path: diagnostic.path.map(String) } : {}),
      }))
      state.updatedAt = new Date().toISOString()
      emit(documentPath, "rendered", state)
    } catch (error) {
      if (!current.controller.signal.aborted) {
        state.error = error instanceof Error ? error.message : String(error)
        emit(documentPath, "failed", state)
      }
    } finally {
      if (running.get(documentPath) === current) running.delete(documentPath)
    }
  }

  return {
    /** Schedule a re-render and return where the preview is written. */
    schedule(documentPath: string): PreviewState {
      const state = states.get(documentPath) ?? { path: previewPathFor(documentPath) }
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
    renderNow: (documentPath: string) => {
      clearTimeout(timers.get(documentPath))
      timers.delete(documentPath)
      return render(documentPath).then(() => ({ ...(states.get(documentPath) ?? { path: previewPathFor(documentPath) }) }))
    },
    state: (documentPath: string) => states.get(documentPath),
    /** Listen to render progress; returns an unsubscribe function. */
    subscribe(listener: (event: PreviewEvent) => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    close(): void {
      closed = true
      listeners.clear()
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      for (const job of running.values()) job.controller.abort()
    },
  }
}

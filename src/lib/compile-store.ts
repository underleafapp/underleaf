import { create } from "zustand"
import type { BlockCulprit } from "./compile-diagnostics"
import type { TypstDiagnostic } from "./typst"

export interface ProposedFix {
  blockId: string
  updatedData: Record<string, unknown>
  explanation: string
}

/**
 * Lifecycle of the shared Typst WASM engine. `loading` means the engine
 * binary (and fonts) are still being fetched on this device; the UI uses
 * this to distinguish "downloading the engine" from actually compiling.
 */
export type EngineStatus = "idle" | "loading" | "ready"

export interface CompileState {
  pdfUrl: string | null
  compileKey: number
  error: string | null
  culprits: BlockCulprit[] | null
  compileDiagnostics: TypstDiagnostic[]
  compileElapsedMs: number
  isCompiling: boolean
  isAiFixing: boolean
  proposedFixes: ProposedFix[] | null
  globalFixError: string | null
  engineStatus: EngineStatus
  engineProgress: number | null
  activeCompileRevision: number | null
  activeCompileRunId: number | null
  lastCompileRevision: number | null

  setPdfBlob: (pdf: Uint8Array<ArrayBuffer>) => void
  clearPdfUrl: () => void
  incrementCompileKey: () => void
  setError: (e: string | null) => void
  setCulprits: (c: BlockCulprit[] | null) => void
  setCompileDiagnostics: (d: TypstDiagnostic[]) => void
  setCompileElapsedMs: (ms: number) => void
  setIsCompiling: (v: boolean) => void
  setIsAiFixing: (v: boolean) => void
  setProposedFixes: (f: ProposedFix[] | null) => void
  setGlobalFixError: (e: string | null) => void
  setEngineStatus: (s: EngineStatus) => void
  setEngineProgress: (p: number | null) => void
  beginCompile: (revision: number) => number
  finishCompile: (runId: number, revision: number, aborted?: boolean) => void
  resetCompile: () => void
}

// The most recently created blob URLs, oldest first. react-pdf tears down the
// previous document asynchronously after pdfUrl changes, so revoking a URL it
// is still reading would fail its in-flight fetch and flash a spurious load
// error. Keep the two most recent URLs alive and only revoke older ones.
let liveUrls: string[] = []

function revokeAllUrls() {
  for (const url of liveUrls) URL.revokeObjectURL(url)
  liveUrls = []
}

const initialPdfUrl: string | null = null
const initialCompileKey = 0
const initialError: string | null = null
const initialCulprits: BlockCulprit[] | null = null
const initialDiagnostics: TypstDiagnostic[] = []
const initialElapsedMs = 0
const initialIsCompiling = false
const initialIsAiFixing = false
const initialProposedFixes: ProposedFix[] | null = null
const initialGlobalFixError: string | null = null
let nextCompileRunId = 0

export const useCompileStore = create<CompileState>()((set) => ({
  pdfUrl: initialPdfUrl,
  compileKey: initialCompileKey,
  error: initialError,
  culprits: initialCulprits,
  compileDiagnostics: initialDiagnostics,
  compileElapsedMs: initialElapsedMs,
  isCompiling: initialIsCompiling,
  isAiFixing: initialIsAiFixing,
  proposedFixes: initialProposedFixes,
  globalFixError: initialGlobalFixError,
  // The engine is app-level state (not per-draft), so these two are
  // deliberately left untouched by resetCompile.
  engineStatus: "idle",
  engineProgress: null,
  activeCompileRevision: null,
  activeCompileRunId: null,
  lastCompileRevision: null,

  setPdfBlob: (pdf: Uint8Array<ArrayBuffer>) => {
    const blob = new Blob([pdf], { type: "application/pdf" })
    const url = URL.createObjectURL(blob)
    liveUrls.push(url)
    while (liveUrls.length > 2) {
      URL.revokeObjectURL(liveUrls.shift()!)
    }
    set({ pdfUrl: url })
  },

  clearPdfUrl: () => {
    revokeAllUrls()
    set({ pdfUrl: null })
  },

  incrementCompileKey: () => set((s) => ({ compileKey: s.compileKey + 1 })),

  setError: (error) => set({ error }),
  setCulprits: (culprits) => set({ culprits }),
  setCompileDiagnostics: (compileDiagnostics) => set({ compileDiagnostics }),
  setCompileElapsedMs: (compileElapsedMs) => set({ compileElapsedMs }),
  setIsCompiling: (isCompiling) => set({ isCompiling }),
  setIsAiFixing: (isAiFixing) => set({ isAiFixing }),
  setProposedFixes: (proposedFixes) => set({ proposedFixes }),
  setGlobalFixError: (globalFixError) => set({ globalFixError }),
  setEngineStatus: (engineStatus) => set({ engineStatus }),
  setEngineProgress: (engineProgress) => set({ engineProgress }),
  beginCompile: (activeCompileRevision) => {
    const activeCompileRunId = ++nextCompileRunId
    set({ activeCompileRevision, activeCompileRunId })
    return activeCompileRunId
  },
  finishCompile: (runId, revision, aborted = false) => set((state) => {
    if (state.activeCompileRunId !== runId) return state
    return {
      activeCompileRevision: null,
      activeCompileRunId: null,
      lastCompileRevision: aborted ? state.lastCompileRevision : revision,
    }
  }),

  resetCompile: () => {
    revokeAllUrls()
    set({
      pdfUrl: initialPdfUrl,
      compileKey: initialCompileKey,
      error: initialError,
      culprits: initialCulprits,
      compileDiagnostics: initialDiagnostics,
      compileElapsedMs: initialElapsedMs,
      isCompiling: initialIsCompiling,
      isAiFixing: initialIsAiFixing,
      proposedFixes: initialProposedFixes,
      globalFixError: initialGlobalFixError,
      activeCompileRevision: null,
      activeCompileRunId: null,
      lastCompileRevision: null,
    })
  },
}))

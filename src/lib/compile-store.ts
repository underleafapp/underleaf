import { create } from "zustand"
import type { TypstDiagnostic } from "./compile-errors"

export type EngineStatus = "idle" | "loading" | "ready"

export interface CompileState {
  error: string | null
  compileDiagnostics: TypstDiagnostic[]
  compileElapsedMs: number
  isCompiling: boolean
  engineStatus: EngineStatus
  engineProgress: number | null
  setError: (error: string | null) => void
  setCompileDiagnostics: (diagnostics: TypstDiagnostic[]) => void
  setCompileElapsedMs: (elapsedMs: number) => void
  setIsCompiling: (isCompiling: boolean) => void
  setEngineStatus: (status: EngineStatus) => void
  setEngineProgress: (progress: number | null) => void
  resetCompile: () => void
}

const initialState = {
  error: null,
  compileDiagnostics: [] as TypstDiagnostic[],
  compileElapsedMs: 0,
  isCompiling: false,
  engineStatus: "idle" as EngineStatus,
  engineProgress: null,
}

export const useCompileStore = create<CompileState>()((set) => ({
  ...initialState,
  setError: (error) => set({ error }),
  setCompileDiagnostics: (compileDiagnostics) => set({ compileDiagnostics }),
  setCompileElapsedMs: (compileElapsedMs) => set({ compileElapsedMs }),
  setIsCompiling: (isCompiling) => set({ isCompiling }),
  setEngineStatus: (engineStatus) => set({ engineStatus }),
  setEngineProgress: (engineProgress) => set({ engineProgress }),
  resetCompile: () => set(initialState),
}))

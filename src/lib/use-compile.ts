import { useMutation } from "@tanstack/react-query"
import { submitCompile, submitDocxExport, warmTypst } from "./api"
import type { Block, VariableDefinition } from "@/types/block"
import type { PdfOptions } from "./api"
import { CompileError, type CompileResult } from "./typst"
import { reportCompileError } from "./report-compile"
import { useCompileStore } from "./compile-store"
import { useDraftStore } from "./draft-store"

warmTypst()

export function useCompile() {
  return useMutation({
    mutationFn: async ({
      title,
      blocks,
      pdfOptions,
      variables,
      signal,
    }: {
      title: string
      blocks: Block[]
      pdfOptions?: PdfOptions
      variables?: VariableDefinition[]
      signal?: AbortSignal
    }): Promise<CompileResult> => {
      const draft = useDraftStore.getState()
      const revision = draft.contentRevision
      const draftId = draft.draftId
      const runId = useCompileStore.getState().beginCompile(revision)
      const isCurrentRun = () => {
        const compileState = useCompileStore.getState()
        const currentDraft = useDraftStore.getState()
        return compileState.activeCompileRunId === runId
          && currentDraft.draftId === draftId
          && currentDraft.contentRevision === revision
      }
      try {
        const result = await submitCompile(title, blocks, pdfOptions, variables, signal)
        if (!isCurrentRun()) throw new DOMException("Compile superseded", "AbortError")
        useCompileStore.getState().finishCompile(runId, revision)
        return result
      } catch (err) {
        if (!isCurrentRun()) {
          useCompileStore.getState().finishCompile(runId, revision, true)
          throw new DOMException("Compile superseded", "AbortError")
        }
        if (err instanceof CompileError) {
          useCompileStore.getState().finishCompile(runId, revision)
          reportCompileError(err)
          throw err
        }
        if (err instanceof DOMException && err.name === "AbortError") {
          useCompileStore.getState().finishCompile(runId, revision, true)
          throw err
        }
        useCompileStore.getState().finishCompile(runId, revision)
        const message = err instanceof Error ? err.message : "Unknown compilation error"
        const wrapped = new CompileError(message, {
          details: err instanceof Error ? err.stack : String(err),
          kind: "internal",
        })
        reportCompileError(wrapped)
        throw wrapped
      }
    },
  })
}

export function useExportDocx() {
  return useMutation({
    mutationFn: async ({
      title,
      blocks,
      pdfOptions,
    }: {
      title: string
      blocks: Block[]
      pdfOptions?: PdfOptions
    }): Promise<Blob> => {
      return submitDocxExport(title, blocks, pdfOptions)
    },
  })
}

import { useMutation } from "@tanstack/react-query"
import { submitCompile, submitDocxExport, warmTypst } from "./api"
import type { Block, VariableDefinition } from "@/types/block"
import type { PdfOptions } from "./api"
import { CompileError, type CompileResult } from "./typst"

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
      try {
        return await submitCompile(title, blocks, pdfOptions, variables, signal)
      } catch (err) {
        if (err instanceof CompileError) {
          throw err
        }
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err
        }
        const message = err instanceof Error ? err.message : "Unknown compilation error"
        throw new CompileError(message, {
          details: err instanceof Error ? err.stack : String(err),
        })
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

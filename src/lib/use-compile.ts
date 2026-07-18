import { useMutation } from "@tanstack/react-query"
import { submitCompile, submitDocxExport, warmTypst } from "./api"
import type { Block } from "@/types/block"
import type { PdfOptions } from "./api"
import { CompileError } from "./typst"

warmTypst()

export function useCompile() {
  return useMutation({
    mutationFn: async ({
      title,
      blocks,
      pdfOptions,
    }: {
      title: string
      blocks: Block[]
      pdfOptions?: PdfOptions
    }): Promise<Uint8Array> => {
      try {
        return await submitCompile(title, blocks, pdfOptions)
      } catch (err) {
        if (err instanceof CompileError) {
          throw err
        }
        const message = err instanceof Error ? err.message : "Unknown compilation error"
        throw new CompileError(message)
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

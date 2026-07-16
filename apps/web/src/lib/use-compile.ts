import { useMutation } from "@tanstack/react-query"
import { submitCompile, warmTypst } from "./api"
import type { Block } from "@/types/block"
import type { PdfOptions } from "./api"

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
      return submitCompile(title, blocks, pdfOptions)
    },
  })
}

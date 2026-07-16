import { useMutation, useQuery } from "@tanstack/react-query"
import { submitCompile, getStatus } from "./api"
import type { Block } from "@/types/block"
import type { PdfOptions } from "./api"

export function useCompile() {
  return useMutation({
    mutationFn: ({ title, blocks, pdfOptions }: { title: string; blocks: Block[]; pdfOptions?: PdfOptions }) =>
      submitCompile(title, blocks, pdfOptions),
  })
}

export function useCompileStatus(id: string | null) {
  return useQuery({
    queryKey: ["compile-status", id],
    queryFn: () => getStatus(id!),
    enabled: !!id,
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data) return 3000
      if (data.status === "done" || data.status === "error") return false
      return 2000
    },
  })
}

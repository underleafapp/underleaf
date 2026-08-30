import { useQuery } from "@tanstack/react-query"
import { loadDraftMetas } from "@/editor/document/repository"
import { loadLocalDocumentMetas } from "@/editor/document/storage"
import { isDesktop } from "@/lib/desktop-env"

export function useDraftMetas(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["draft-metas"],
    queryFn: () => isDesktop() ? loadLocalDocumentMetas() : loadDraftMetas(),
    staleTime: 30_000,
    enabled: options?.enabled ?? true,
  })
}

import { useQuery } from "@tanstack/react-query"
import { loadDraftMetas } from "@/editor/document/repository"

export function useDraftMetas(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["draft-metas"],
    queryFn: loadDraftMetas,
    staleTime: 30_000,
    enabled: options?.enabled ?? true,
  })
}

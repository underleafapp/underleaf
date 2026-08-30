import { useQuery } from "@tanstack/react-query"
import { loadDraftMetas } from "@/editor/document/repository"
import { loadLocalDocumentMetas } from "@/editor/document/storage"
import { isDesktop } from "@/lib/desktop-env"

export interface UseDraftMetasOptions {
  enabled?: boolean
  includeTrashed?: boolean
  trashedOnly?: boolean
}

export function useDraftMetas(options: UseDraftMetasOptions = {}) {
  const includeTrashed = options.includeTrashed ?? false
  const trashedOnly = options.trashedOnly ?? false

  return useQuery({
    // Preserve the long-standing key for the normal list so existing folder
    // and home mutations can update it directly. Trash uses a separate cache
    // and a server-side filter, so a long active document list cannot hide
    // older trashed documents behind the list limit.
    queryKey: trashedOnly
      ? ["draft-metas", { trashedOnly: true }]
      : includeTrashed
        ? ["draft-metas", { includeTrashed: true }]
        : ["draft-metas"],
    queryFn: () => isDesktop() ? loadLocalDocumentMetas() : loadDraftMetas({ includeTrashed, trashedOnly }),
    staleTime: 30_000,
    enabled: options.enabled ?? true,
  })
}

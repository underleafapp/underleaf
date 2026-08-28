import { getApiUrl } from "@/lib/api-url"
import { apiHeaders } from "@/lib/draft-storage"

export type DraftPreviewKind = "heading" | "body" | "code" | "table" | "media" | "divider" | "meta"

export interface DraftPreviewBlock {
  kind: DraftPreviewKind
  label: string
  text?: string
}

export interface DraftPreview {
  blocks: DraftPreviewBlock[]
}

export async function loadDraftPreview(id: string): Promise<DraftPreview | null> {
  const response = await fetch(getApiUrl(`/api/drafts/${encodeURIComponent(id)}?preview=1`), {
    headers: apiHeaders(),
    credentials: "same-origin",
  })

  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Failed to load document preview (${response.status})`)

  const data = await response.json() as { blocks?: unknown[] }
  const blocks = Array.isArray(data.blocks)
    ? data.blocks.filter((block): block is DraftPreviewBlock => {
      if (!block || typeof block !== "object") return false
      const candidate = block as Record<string, unknown>
      return typeof candidate.kind === "string" && typeof candidate.label === "string"
    })
    : []

  return { blocks }
}

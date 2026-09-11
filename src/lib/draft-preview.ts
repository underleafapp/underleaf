import { ApiError } from "@/lib/api-client"
import { draftApiClient } from "@/lib/draft-api-client"
import { isDesktop } from "@/lib/desktop-env"
import { isLocalDocumentPath, loadLocalDocumentV2 } from "@/editor/document/storage"
import { extractDraftText } from "@/editor/document/draft-meta"

export type DraftPreviewKind = "heading" | "body" | "code" | "table" | "media" | "divider" | "meta"

export interface DraftPreviewItem {
  kind: DraftPreviewKind
  label: string
  text?: string
}

export interface DraftPreview {
  items: DraftPreviewItem[]
}

function textOf(node: unknown): string {
  return extractDraftText(node)
}

export async function loadDraftPreview(id: string): Promise<DraftPreview | null> {
  if (isDesktop() && isLocalDocumentPath(id)) {
    try {
      const local = await loadLocalDocumentV2(id)
      if (!local.ok) return null
      const items = (local.document.content ?? []).map((n) => {
        const node = n as Record<string, unknown>
        const type = typeof node.type === "string" ? node.type : "p"
        const text = textOf(node).trim()
        const kind: DraftPreviewKind = type.startsWith("h") ? "heading" : type === "code_block" ? "code" : type === "table" ? "table" : type === "img" ? "media" : type === "hr" ? "divider" : "body"
        return { kind, label: type, ...(text ? { text } : {}) }
      })
      return { items }
    } catch {
      return null
    }
  }

  let data: Record<string, unknown>
  try {
    data = await draftApiClient.load(id)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    if (error instanceof ApiError) throw new Error(`Failed to load document preview (${error.status})`, { cause: error })
    throw error
  }
  const content = Array.isArray(data.content) ? data.content : []
  const items = content.filter((node): node is Record<string, unknown> => Boolean(node && typeof node === "object")).map((node) => {
    const type = typeof node.type === "string" ? node.type : "p"
    const text = textOf(node).trim()
    const kind: DraftPreviewKind = type.startsWith("h") ? "heading" : type === "code_block" ? "code" : type === "table" ? "table" : type === "img" ? "media" : type === "hr" ? "divider" : "body"
    return { kind, label: type, ...(text ? { text } : {}) }
  })
  return { items }
}

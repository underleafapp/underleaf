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

const PREVIEW_KIND_BY_TYPE: Readonly<Record<string, DraftPreviewKind>> = {
  code_block: "code",
  table: "table",
  img: "media",
  hr: "divider",
}

function previewItem(node: Record<string, unknown>): DraftPreviewItem {
  const type = typeof node.type === "string" ? node.type : "p"
  const text = textOf(node).trim()
  const kind = type.startsWith("h") ? "heading" : (PREVIEW_KIND_BY_TYPE[type] ?? "body")
  return { kind, label: type, ...(text ? { text } : {}) }
}

function previewItems(content: unknown): DraftPreviewItem[] {
  if (!Array.isArray(content)) return []
  return content
    .filter((node): node is Record<string, unknown> => Boolean(node && typeof node === "object" && !Array.isArray(node)))
    .map(previewItem)
}

export async function loadDraftPreview(id: string): Promise<DraftPreview | null> {
  if (isDesktop() && isLocalDocumentPath(id)) {
    try {
      const local = await loadLocalDocumentV2(id)
      if (!local.ok) return null
      return { items: previewItems(local.document.content) }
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
  return { items: previewItems(data.content) }
}

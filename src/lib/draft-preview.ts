import { getApiUrl } from "@/lib/api-url"
import { apiHeaders } from "@/editor/document/repository"
import { isDesktop } from "@/lib/desktop-env"
import { isLocalDocumentPath, loadLocalDocumentV2 } from "@/editor/document/storage"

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
  if (!node || typeof node !== "object") return ""
  const value = node as { text?: unknown; children?: unknown }
  if (typeof value.text === "string") return value.text
  return Array.isArray(value.children) ? value.children.map(textOf).join("") : ""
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

  const response = await fetch(getApiUrl(`/api/drafts/${encodeURIComponent(id)}`), {
    headers: apiHeaders(),
    credentials: "same-origin",
  })

  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Failed to load document preview (${response.status})`)

  const data = await response.json() as { content?: unknown[] }
  const items = (data.content ?? []).filter((node): node is Record<string, unknown> => Boolean(node && typeof node === "object")).map((node) => {
    const type = typeof node.type === "string" ? node.type : "p"
    const text = textOf(node).trim()
    const kind: DraftPreviewKind = type.startsWith("h") ? "heading" : type === "code_block" ? "code" : type === "table" ? "table" : type === "img" ? "media" : type === "hr" ? "divider" : "body"
    return { kind, label: type, ...(text ? { text } : {}) }
  })
  return { items }
}

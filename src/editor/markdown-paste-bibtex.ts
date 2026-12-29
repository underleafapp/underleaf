import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA } from "@underleaf/document-core/references"
import { parseBibtex } from "@/lib/markdown-parse"

type Block = { id?: unknown; type?: unknown; entries?: unknown }

/** Keys of the document's bibliography, so a pasted bare `@key` can become a citation. */
export function citationKeysOf(content: Value): string[] {
  const bibliography = (content as Block[]).find((node) => node.type === "bibliography")
  const entries = Array.isArray(bibliography?.entries) ? bibliography.entries as Array<{ key?: unknown }> : []
  return entries.flatMap((entry) => (typeof entry.key === "string" ? [entry.key] : []))
}

export function hasBibliography(content: Value): boolean {
  return (content as Block[]).some((node) => node.type === "bibliography")
}

/**
 * A pasted ```bibtex fence merges into the document's single bibliography
 * with the same semantics as the importBibtex operation (existing keys win).
 */
export async function mergeBibtexIntoEditor(editor: PlateEditor, texts: readonly string[]): Promise<void> {
  for (const bibtex of texts) {
    const index = (editor.children as Block[]).findIndex((node) => node.type === "bibliography")
    if (index < 0) return
    const current = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(editor.children[index])
    if (!current.success) continue
    const result = await parseBibtex({ source: bibtex, existing: current.data.entries, replaceExisting: false })
    if (result.entries.length === 0 || !result.merged) continue
    const latestIndex = (editor.children as Block[]).findIndex((node) => node.type === "bibliography")
    if (latestIndex < 0) return
    editor.tf.setNodes({ entries: result.merged.entries } as never, { at: [latestIndex] })
  }
}

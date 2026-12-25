import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { mergeBibliographyEntries, parseBibtex } from "@underleaf/document-core/bibtex"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA } from "@underleaf/document-core/references"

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
export function mergeBibtexIntoEditor(editor: PlateEditor, texts: readonly string[]): void {
  for (const bibtex of texts) {
    const index = (editor.children as Block[]).findIndex((node) => node.type === "bibliography")
    if (index < 0) return
    const current = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(editor.children[index])
    const imported = parseBibtex(bibtex).entries
    if (!current.success || imported.length === 0) continue
    editor.tf.setNodes({ entries: mergeBibliographyEntries(current.data.entries, imported).entries } as never, { at: [index] })
  }
}

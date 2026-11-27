import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { applyImportBibtex, generateImportBibtex } from "@underleaf/document-core/bibliography-operations"
import type { NativeDocumentState } from "@underleaf/document-core/operations"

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
    const state = { content: editor.children, title: "", publishing: {}, variables: [] } as unknown as NativeDocumentState
    const generated = generateImportBibtex({ bibtex }, state)
    if (!generated.success || generated.operation.create) continue
    const next = applyImportBibtex(state, generated.operation)
    const merged = (next?.content as Block[] | undefined)?.find((node) => node.id === generated.operation.bibliographyId)
    const index = (editor.children as Block[]).findIndex((node) => node.id === generated.operation.bibliographyId)
    if (merged && index >= 0) editor.tf.setNodes({ entries: merged.entries } as never, { at: [index] })
  }
}

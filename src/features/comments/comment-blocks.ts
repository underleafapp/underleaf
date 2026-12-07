import type { PlateEditor } from "platejs/react"
import type { TElement } from "platejs"

/** The id of the block a point sits in: its nearest element above with an id. */
export function blockIdAt(editor: PlateEditor, path: number[]): string | undefined {
  for (let depth = path.length; depth > 0; depth -= 1) {
    const node = editor.api.node(path.slice(0, depth))?.[0] as (TElement & { id?: unknown }) | undefined
    if (node && typeof node.id === "string") return node.id
  }
  return undefined
}

/** The block and its path, by id. */
export function blockById(editor: PlateEditor, id: string): { node: TElement, path: number[] } | undefined {
  const found = editor.api.node<TElement>({ at: [], match: (node) => (node as { id?: unknown }).id === id })
  return found ? { node: found[0], path: found[1] } : undefined
}

export function blockExcerpt(editor: PlateEditor, id: string): string | undefined {
  const block = blockById(editor, id)
  if (!block) return undefined
  const text = editor.api.string(block.path).replace(/\s+/g, " ").trim()
  return text.length > 90 ? `${text.slice(0, 90).trimEnd()}…` : text || "Empty block"
}

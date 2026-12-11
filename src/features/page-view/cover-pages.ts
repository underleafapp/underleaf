import { useMemo } from "react"
import { useEditorSelector, type PlateEditor } from "platejs/react"
import { useStore } from "zustand"
import { blockPagesStore } from "./block-pages-store"

/** The sheets (from 0) that hold a cover block: print gives them no header, footer or page number. */
export function useCoverPages(editor: PlateEditor): ReadonlySet<number> {
  const ids = useEditorSelector(
    (current) => current.children.flatMap((node) => (node.type === "entry" && node.kind === "cover" && typeof node.id === "string" ? [node.id] : [])).join(","),
    [],
  )
  const pages = useStore(blockPagesStore(editor), (state) => state.pages)
  return useMemo(() => new Set(ids ? ids.split(",").flatMap((id) => (pages.has(id) ? [pages.get(id)! - 1] : [])) : []), [ids, pages])
}

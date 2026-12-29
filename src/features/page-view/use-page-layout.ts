import { useEffect, useState, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { setBlockPages } from "./block-pages-store"
import type { SheetGeometry } from "./sheet-css"
import { createLayoutPass } from "./layout-pass"
import { schedulePageLayout } from "./layout-scheduler"

export interface PageLayoutOptions {
  editor: PlateEditor
  /** The `.ul-sheet` element: its top edge is the top of the first page. */
  sheetRef: RefObject<HTMLElement | null>
  geometry: SheetGeometry
  /** CSS zoom applied to the sheet (measured rectangles come back scaled). */
  zoom: number
  /** Every h1 opens a new page. */
  chapterBreaks: boolean
  /** Changes whenever something outside the blocks moves them (cover, title block, stylesheet). */
  revision: string
  /** False in the continuous view: no pages, the blocks stay where they fall. */
  enabled?: boolean
}

export function usePageLayout({ editor, sheetRef, geometry, zoom, chapterBreaks, revision, enabled = true }: PageLayoutOptions): number {
  const [pageCount, setPageCount] = useState(1)

  useEffect(() => {
    const sheet = sheetRef.current
    if (!enabled) {
      // The previous effect's cleanup already took the opened space away; nothing is on a page now.
      setPageCount(1)
      setBlockPages(editor, new Map())
      return
    }
    if (!sheet || typeof ResizeObserver === "undefined") return
    const pass = createLayoutPass(editor, sheet, geometry, zoom, chapterBreaks)
    return schedulePageLayout(sheet, (state) => {
      const result = pass.run(state)
      if (!result) return false
      const { layout, moving } = result
      setPageCount((current) => (current === layout.pageCount ? current : layout.pageCount))
      const pages = new Map<string, number>()
      for (const [id, placement] of layout.placements) if (!id.startsWith("#")) pages.set(id, placement.page + 1)
      setBlockPages(editor, pages)
      return moving
    }, pass.reset)
  }, [editor, sheetRef, geometry, zoom, chapterBreaks, revision, enabled])

  return pageCount
}

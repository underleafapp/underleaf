import { useEffect, useState } from "react"
import { engineLayoutStore } from "@/features/typst/typst-layout"
import { typstEngine } from "@/features/typst/typst-engine"
import type { PageCarets } from "@/features/typst/typst-carets"

export interface TypstPages {
  /** An image URL per sheet; undefined where no drawing has arrived yet (the sheet shows the paper alone). */
  urls: Array<string | undefined>
  /** Where each character of the sheet's text sits on that drawing, so the caret matches what is shown. */
  carets: Array<PageCarets | undefined>
}

const EMPTY: TypstPages = { urls: [], carets: [] }

/**
 * The pages Typst laid out, as the editor shows them: each sheet is the page
 * the PDF prints, drawn by Typst as SVG. A page is fetched again only when its
 * hash changes, so a keystroke redraws the page it lands on and nothing else.
 *
 * Returns an image URL per sheet (undefined where no drawing has arrived yet,
 * and the sheet then shows the paper alone). The URLs are object URLs owned by
 * this hook: one per hash, revoked once no sheet shows or wants it.
 */
export function useTypstPages(editor: object, enabled: boolean): TypstPages {
  const [pages, setPages] = useState<TypstPages>(EMPTY)

  useEffect(() => {
    if (!enabled) return
    const engine = typstEngine()
    if (!engine.paints) return
    const store = engineLayoutStore(editor)
    const byHash = new Map<string, string>()
    const caretsByHash = new Map<string, PageCarets>()
    const inFlight = new Set<string>()
    let disposed = false
    let wanted: string[] = []

    // What each sheet shows: the newest drawing of its page, or until that arrives the one before,
    // so a page that changed keeps its old drawing for the moment it takes to draw the new one.
    let shown: Array<string | undefined> = []
    const publish = () => {
      if (disposed) return
      shown = wanted.map((hash, index) => (byHash.has(hash) ? hash : shown[index]))
      const next = shown.map((hash) => (hash === undefined ? undefined : byHash.get(hash)))
      const carets = shown.map((hash) => (hash === undefined ? undefined : caretsByHash.get(hash)))
      setPages((current) => (next.length === current.urls.length && next.every((url, index) => url === current.urls[index]) ? current : { urls: next, carets }))
      const keep = new Set<string | undefined>([...wanted, ...shown])
      for (const [hash, url] of byHash) {
        if (!keep.has(hash)) {
          URL.revokeObjectURL(url)
          byHash.delete(hash)
          caretsByHash.delete(hash)
        }
      }
    }

    const fetchPage = async (index: number, hash: string) => {
      inFlight.add(hash)
      try {
        const answer = await engine.pageSvg(index + 1)
        if (disposed || !answer) return
        // The engine laid the document out again meanwhile: this drawing may be of a newer layout.
        if (!byHash.has(answer.hash) && wanted.includes(answer.hash)) {
          byHash.set(answer.hash, URL.createObjectURL(new Blob([answer.svg], { type: "image/svg+xml" })))
          caretsByHash.set(answer.hash, answer.carets)
          publish()
        }
      } catch (error) {
        console.error("Typst page drawing failed:", error)
      } finally {
        inFlight.delete(hash)
      }
    }

    const sync = () => {
      const pages = store.getState().map?.pages
      if (!pages) return
      wanted = pages
      publish()
      // Pages nearest the top of the window first would be better; order of the document will do for now.
      pages.forEach((hash, index) => {
        if (!byHash.has(hash) && !inFlight.has(hash)) void fetchPage(index, hash)
      })
    }

    const stop = store.subscribe(sync)
    sync()
    return () => {
      disposed = true
      stop()
      for (const url of byHash.values()) URL.revokeObjectURL(url)
      byHash.clear()
      caretsByHash.clear()
      setPages(EMPTY)
    }
  }, [editor, enabled])

  return pages
}

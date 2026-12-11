import { useEffect, useState } from "react"
import { engineLayoutStore } from "@/features/typst/typst-layout"
import { typstEngine } from "@/features/typst/typst-engine"
import type { PageCarets } from "@/features/typst/typst-carets"

/** A full-width band of a page drawn again after a keystroke, laid over the page's drawing. */
export interface PageBand {
  /** Points from the page's top edge. */
  top: number
  height: number
  url: string
}

/** What a sheet shows: Typst's page as an image, with the bands drawn since laid over it. */
export interface PageDrawing {
  url: string
  bands: readonly PageBand[]
  /** Where each character of the page's text sits on this drawing, so the caret matches what is shown. */
  carets: PageCarets
}

export interface TypstPages {
  /** A drawing per sheet; undefined where none has arrived yet (the sheet shows the paper alone). */
  drawings: Array<PageDrawing | undefined>
  carets: Array<PageCarets | undefined>
}

const EMPTY: TypstPages = { drawings: [], carets: [] }

/**
 * An object URL for an SVG drawing, resolved once the browser has decoded it, so swapping an image
 * to it never shows a blank or half-drawn page.
 */
async function decoded(svg: string): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
  const image = new Image()
  image.src = url
  await image.decode().catch(() => undefined)
  return url
}

const overlaps = (a: { top: number; height: number }, b: { top: number; height: number }) =>
  a.top < b.top + b.height && b.top < a.top + a.height

/**
 * The pages Typst laid out, as the editor shows them: each sheet is the page
 * the PDF prints, drawn by Typst as SVG. A page is fetched again only when its
 * hash changes, so a keystroke redraws the page it lands on and nothing else.
 *
 * A keystroke that leaves its paragraph's lines in place does not redraw the
 * page at all: the engine sends the band of the page around the paragraph
 * (`onFastPage`), laid over the page's drawing, and when the full layout draws
 * the page the same, that drawing with its bands stands for the new page.
 * Decoding a band costs the browser a fraction of a whole page.
 *
 * Object URLs are owned by this hook and revoked once nothing shows or wants them.
 */
export function useTypstPages(editor: object, enabled: boolean): TypstPages {
  const [pages, setPages] = useState<TypstPages>(EMPTY)

  useEffect(() => {
    if (!enabled) return
    const engine = typstEngine()
    if (!engine.paints) return
    const store = engineLayoutStore(editor)
    const byHash = new Map<string, PageDrawing>()
    const inFlight = new Set<string>()
    // Every object URL made, and those still decoding (not yet in any drawing).
    const created = new Set<string>()
    const decoding = new Set<string>()
    let disposed = false
    let wanted: string[] = []

    // A keystroke's drawing, shown on its sheet until that sheet's page from a newer layout is
    // drawn. `base` is the hash the sheet wanted when the keystroke's band arrived.
    const fast = new Map<number, { drawing: PageDrawing; base: string | undefined; seq: number }>()
    // The newest keystroke drawing asked for on each sheet, while its band decodes.
    const latest = new Map<number, { seq: number; drawing: Promise<PageDrawing | undefined> }>()
    let fastSeq = 0
    // Page hashes the full layout drew the same as a keystroke's drawing still decoding.
    const pendingSame = new Map<string, Promise<PageDrawing | undefined>>()

    // What each sheet shows: the newest drawing of its page, or until that arrives the one before,
    // so a page that changed keeps its old drawing for the moment it takes to draw the new one.
    let shown: Array<PageDrawing | undefined> = []
    const publish = () => {
      if (disposed) return
      for (const [index, entry] of fast) {
        if (wanted[index] !== entry.base && byHash.has(wanted[index]!)) fast.delete(index)
      }
      shown = wanted.map((hash, index) => fast.get(index)?.drawing ?? byHash.get(hash) ?? shown[index])
      const carets = shown.map((drawing) => drawing?.carets)
      setPages((current) => (shown.length === current.drawings.length && shown.every((drawing, index) => drawing === current.drawings[index]) ? current : { drawings: shown, carets }))
      // Drop drawings no sheet shows or wants, then every URL no drawing holds.
      const keep = new Set(wanted)
      for (const hash of byHash.keys()) if (!keep.has(hash)) byHash.delete(hash)
      const live = new Set<string>(decoding)
      const hold = (drawing: PageDrawing | undefined) => {
        if (!drawing) return
        live.add(drawing.url)
        for (const band of drawing.bands) live.add(band.url)
      }
      byHash.forEach(hold)
      shown.forEach(hold)
      for (const entry of fast.values()) hold(entry.drawing)
      for (const url of created) {
        if (!live.has(url)) {
          URL.revokeObjectURL(url)
          created.delete(url)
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
          const url = await decoded(answer.svg)
          created.add(url)
          if (disposed || byHash.has(answer.hash)) return publish()
          byHash.set(answer.hash, { url, bands: [], carets: answer.carets })
          publish()
        }
      } catch (error) {
        console.error("Typst page drawing failed:", error)
      } finally {
        inFlight.delete(hash)
      }
    }

    const stopFast = engine.onFastPage((event) => {
      if (event.kind === "page") {
        const index = event.page.page - 1
        const base = wanted[index]
        // The band is the change from the page's last layout: without that drawing it has nothing to lie on.
        const seq = ++fastSeq
        const { top, height, svg } = event.page.band
        const drawing = (async () => {
          const under = base === undefined ? undefined : byHash.get(base) ?? (await pendingSame.get(base))
          if (!under) return undefined
          const pending = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
          decoding.add(pending)
          const image = new Image()
          image.src = pending
          await image.decode().catch(() => undefined)
          decoding.delete(pending)
          created.add(pending)
          const band = { top, height, url: pending }
          return { url: under.url, bands: [...under.bands.filter((other) => !overlaps(other, band)), band], carets: event.page.carets }
        })()
        latest.set(index, { seq, drawing })
        void drawing.then((next) => {
          const current = fast.get(index)
          // Nothing to lie on, or a later keystroke's band got there first.
          if (disposed || !next || (current && current.seq > seq)) return publish()
          fast.set(index, { drawing: next, base, seq })
          publish()
        })
      } else {
        // The full layout drew this page as the keystroke's drawing just before it: that drawing is
        // the page's, no fetch needed. (Events come in order: the newest band is the one it speaks of.)
        const entry = latest.get(event.page - 1)
        if (!entry) return
        const same = entry.drawing.then((drawing) => {
          pendingSame.delete(event.hash)
          if (disposed || !drawing || byHash.has(event.hash)) {
            if (!disposed) sync()
            return undefined
          }
          byHash.set(event.hash, drawing)
          sync()
          return drawing
        })
        pendingSame.set(event.hash, same)
      }
    })

    function sync() {
      const pages = store.getState().map?.pages
      if (!pages) return
      wanted = pages
      publish()
      // Pages nearest the top of the window first would be better; order of the document will do for now.
      pages.forEach((hash, index) => {
        if (!byHash.has(hash) && !inFlight.has(hash) && !pendingSame.has(hash)) void fetchPage(index, hash)
      })
    }

    const stop = store.subscribe(sync)
    sync()
    return () => {
      disposed = true
      stop()
      stopFast()
      for (const url of created) URL.revokeObjectURL(url)
      created.clear()
      byHash.clear()
      fast.clear()
      latest.clear()
      pendingSame.clear()
      setPages(EMPTY)
    }
  }, [editor, enabled])

  return pages
}

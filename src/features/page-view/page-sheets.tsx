import type { PublishingSettings } from "@underleaf/document-core/schema"
import { watermarkDataUri } from "@underleaf/document-export/print/print-css"
import { coverBleedColor, marginBoxesFor, type SheetGeometry } from "./sheet-css"
import type { PageDrawing } from "./typst-pages"

const PT = 96 / 72

interface PageSheetsProps {
  count: number
  geometry: SheetGeometry
  publishing: Partial<PublishingSettings> | undefined
  title: string
  hasCover: boolean
  /** Sheets that hold a cover block (no margin boxes). */
  coverPages?: ReadonlySet<number>
  /** The running section each sheet shows, by sheet index. */
  sections?: ReadonlyArray<string | undefined>
  /** Typst's drawing of each page, by sheet index: where there is one, the sheet is that page. */
  drawings?: ReadonlyArray<PageDrawing | undefined>
}

/**
 * The paper: one sheet per page, behind the editable content, with the desk
 * showing between them. Each sheet draws what print puts in its margins
 * (running header, footer text, page number).
 */
export function PageSheets({ count, geometry, publishing, title, hasCover, coverPages, sections, drawings }: PageSheetsProps) {
  // 4mm between the text area and a margin box, as in the `@page` rules.
  const offset = (4 * 96) / 25.4
  // Print draws the watermark as each page's background (print-css); a sheet shows the same image.
  const watermark = Array.from(publishing?.watermark?.trim() ?? '').slice(0, 24).join('').toUpperCase()
  const coverBleed = coverBleedColor(publishing, hasCover)
  const watermarkImage = watermark ? `url("${watermarkDataUri(watermark)}") center / 100% 100% no-repeat` : undefined
  return (
    <div aria-hidden="true" contentEditable={false} className="pointer-events-none absolute inset-0 select-none">
      {Array.from({ length: count }, (_, index) => {
        const drawing = drawings?.[index]
        if (drawing) {
          // Typst's page: paper, margins, header, footer, footnotes and watermark exactly as the PDF prints them.
          return (
            <div key={index} data-page-sheet={index + 1} data-typst-page="" className="absolute inset-x-0 overflow-hidden rounded-xl shadow-page" style={{ top: index * geometry.periodPx, height: geometry.heightPx, background: "var(--ul-bg)" }}>
              <img src={drawing.url} alt="" draggable={false} decoding="sync" className="block size-full" />
              {/* Bands redrawn since, each the page's own pixels across its width. */}
              {drawing.bands.map((band) => (
                <img key={band.url} src={band.url} alt="" draggable={false} decoding="sync" className="absolute inset-x-0 block w-full" style={{ top: band.top * PT, height: band.height * PT }} />
              ))}
            </div>
          )
        }
        const boxes = marginBoxesFor(index, publishing, { title, hasCover, section: sections?.[index], blank: coverPages?.has(index) })
        // A full-bleed cover paints the whole first sheet in its own color, as print's `@page cover` does.
        const paper = hasCover && index === 0 && coverBleed ? coverBleed : watermarkImage ? `${watermarkImage}, var(--ul-bg)` : "var(--ul-bg)"
        const text = { fontFamily: "var(--ul-font)", fontSize: `${boxes.fontSizePt}pt`, color: "var(--ul-muted)", lineHeight: 1.2 }
        return (
          <div
            key={index}
            data-page-sheet={index + 1}
            className="absolute inset-x-0 rounded-xl shadow-page"
            style={{ top: index * geometry.periodPx, height: geometry.heightPx, background: paper }}
          >
            {(boxes.header || boxes.headerRight) && (
              <div className="absolute inset-x-0 top-0 flex items-end justify-between" style={{ ...text, height: geometry.marginPx, padding: `0 ${geometry.marginPx}px ${offset}px` }}>
                <span>{boxes.header}</span>
                <span>{boxes.headerRight}</span>
              </div>
            )}
            {(boxes.footer || boxes.number) && (
              <div className="absolute inset-x-0 bottom-0" style={{ ...text, height: geometry.marginPx, padding: `${offset}px ${geometry.marginPx}px 0` }}>
                {boxes.footer && <span className="absolute left-0" style={{ left: geometry.marginPx }}>{boxes.footer}</span>}
                {boxes.number && <span className="block text-center">{boxes.number}</span>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

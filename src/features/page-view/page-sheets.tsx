import type { PublishingSettings } from "@underleaf/document-core/schema"
import { watermarkDataUri } from "@underleaf/document-export/print/print-css"
import { coverFullBleedColor } from "@underleaf/document-export/print/print-css"
import { marginBoxesFor, type SheetGeometry } from "./sheet-css"
import { PRINT_MODE } from "@/lib/print-mode"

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
}

/**
 * The paper: one sheet per page, behind the editable content, with the desk
 * showing between them. Each sheet draws what print puts in its margins
 * (running header, footer text, page number).
 */
export function PageSheets({ count, geometry, publishing, title, hasCover, coverPages, sections }: PageSheetsProps) {
  // 4mm between the text area and a margin box, as in the `@page` rules.
  const offset = (4 * 96) / 25.4
  // Print draws the watermark as each page's background (print-css); a sheet shows the same image.
  const watermark = Array.from(publishing?.watermark?.trim() ?? '').slice(0, 24).join('').toUpperCase()
  const coverBleed = coverFullBleedColor(publishing ?? {}, hasCover)
  const watermarkImage = watermark ? `url("${watermarkDataUri(watermark)}") center / 100% 100% no-repeat` : undefined
  return (
    <div aria-hidden="true" contentEditable={false} className="pointer-events-none absolute inset-0 select-none">
      {Array.from({ length: count }, (_, index) => {
        const boxes = marginBoxesFor(index, publishing, { title, hasCover, section: sections?.[index], blank: coverPages?.has(index) })
        // A full-bleed cover paints the whole first sheet in its own color, as print's `@page cover` does.
        const paper = hasCover && index === 0 && coverBleed ? coverBleed : watermarkImage ? `${watermarkImage}, var(--ul-bg)` : "var(--ul-bg)"
        const text = { fontFamily: "var(--ul-font)", fontSize: `${boxes.fontSizePt}pt`, color: "var(--ul-muted)", lineHeight: 1.2 }
        return (
          <div
            key={index}
            data-page-sheet={index + 1}
            data-margin={geometry.marginPx}
            className={PRINT_MODE ? "absolute inset-x-0" : "absolute inset-x-0 rounded-xl shadow-page"}
            style={{ top: index * geometry.periodPx, height: geometry.heightPx, background: paper }}
          >
            {(boxes.header || boxes.headerRight) && (
              // One line each: a long title or section name is cut short with an ellipsis instead of wrapping into the text.
              <div data-running-header className="absolute inset-x-0 top-0 flex items-end justify-between gap-[1.5em]" style={{ ...text, height: geometry.marginPx, padding: `0 ${geometry.marginPx}px ${offset}px` }}>
                <span className={boxes.headerRight ? "min-w-0 max-w-[45%] shrink-0 truncate" : "min-w-0 truncate"}>{boxes.header}</span>
                <span className="min-w-0 truncate text-right">{boxes.headerRight}</span>
              </div>
            )}
            {(boxes.footer || boxes.number) && (
              // The number sits in the middle; a footer text too long for its half pushes it right, as in the PDF.
              <div className="absolute inset-x-0 bottom-0 grid grid-cols-[minmax(max-content,1fr)_auto_minmax(0,1fr)] content-start gap-x-[1.5em]" style={{ ...text, height: geometry.marginPx, padding: `${offset}px ${geometry.marginPx}px 0` }}>
                <span className="whitespace-nowrap">{boxes.footer}</span>
                <span>{boxes.number}</span>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

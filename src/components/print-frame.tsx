import * as React from "react"
import { PRINT_FRAME_SANDBOX } from "@/editor/export/print/print-view"
import { cn } from "@/lib/utils"

interface PrintFrameProps {
  html: string
  zoom?: number
  title?: string
  className?: string
  /**
   * Lays the page out in pages inside the frame (`paginatePrintFrame`), so it
   * shows what prints, page numbers included. Until it is done the frame
   * shows nothing; if it fails, the HTML as it is.
   */
  paginate?: (frame: HTMLIFrameElement) => Promise<unknown>
}

/** A sandboxed view of print HTML at a given zoom. */
export function PrintFrame({ html, zoom = 1, title = "Print preview", className, paginate }: PrintFrameProps) {
  const frameRef = React.useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = React.useState(!paginate)
  const applyZoom = React.useCallback(() => {
    const doc = frameRef.current?.contentDocument
    if (doc) doc.documentElement.style.zoom = String(zoom)
  }, [zoom])
  React.useEffect(() => { if (ready) applyZoom() }, [applyZoom, ready])

  React.useEffect(() => {
    const frame = frameRef.current
    if (!paginate || !frame) return
    let cancelled = false
    setReady(false)
    paginate(frame)
      .catch(() => {
        if (!cancelled) frame.srcdoc = html
      })
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => { cancelled = true }
  }, [html, paginate])

  return (
    <iframe
      ref={frameRef}
      title={title}
      srcDoc={paginate ? undefined : html}
      onLoad={() => { if (ready) applyZoom() }}
      // Static markup gets only same-origin access (for zoom). A paginated view also runs
      // Paged.js, which the page's own script policy lets run and nothing else.
      sandbox={paginate ? PRINT_FRAME_SANDBOX : "allow-same-origin"}
      className={cn("size-full border-0 bg-transparent", !ready && "invisible", className)}
    />
  )
}

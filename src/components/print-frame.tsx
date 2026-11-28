import * as React from "react"
import { cn } from "@/lib/utils"

/** A static, sandboxed view of print HTML at a given zoom. */
export function PrintFrame({ html, zoom = 1, title = "Print preview", className }: { html: string; zoom?: number; title?: string; className?: string }) {
  const frameRef = React.useRef<HTMLIFrameElement>(null)
  const applyZoom = React.useCallback(() => {
    const doc = frameRef.current?.contentDocument
    if (doc) doc.documentElement.style.zoom = String(zoom)
  }, [zoom])
  React.useEffect(() => { applyZoom() }, [applyZoom])
  return (
    <iframe
      ref={frameRef}
      title={title}
      srcDoc={html}
      onLoad={applyZoom}
      // Document content is static markup; it gets no scripts, only same-origin access for zoom.
      sandbox="allow-same-origin"
      className={cn("size-full border-0 bg-transparent", className)}
    />
  )
}

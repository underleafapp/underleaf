import { memo, useState, useRef, useEffect, useLayoutEffect, useCallback } from "react"
import { Document, Page } from "react-pdf"
import { WarningCircleIcon, ArrowCounterClockwiseIcon, SpinnerGapIcon } from "@phosphor-icons/react"
import { motion } from "motion/react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { logger } from "@/lib/client-logger"
import { ensurePdfjsWorker } from "@/lib/pdfjs-setup"
import "react-pdf/dist/Page/AnnotationLayer.css"
import "react-pdf/dist/Page/TextLayer.css"

ensurePdfjsWorker()

export interface PdfViewerProps {
  pdfUrl: string
  scale?: number
  onScaleChange?: (scale: number) => void
  enablePinchToResize?: boolean
  onLoadError?: () => void
  onDocumentReady?: (pdfUrl: string) => void
  onPageCountChange?: (count: number) => void
  renderTextLayer?: boolean
  renderAnnotationLayer?: boolean
}

// Render every page below this count. Above it we window to keep the DOM and
// canvas memory bounded no matter how large the compiled PDF is.
const SMALL_DOC_PAGES = 3
const WINDOW_BUFFER = 1
const MAX_RENDER_DPR = 1.5
const PAGE_GAP = 16
const PAGE_PADDING = 16
const PAGE_ASPECT_RATIO = 1.4142
// If the first page never reports a render (a silent stall, not an error),
// fall back to a ready state so the preview never hangs in a loading state.
const FIRST_PAGE_RENDER_TIMEOUT_MS = 5000

interface WindowLayout {
  start: number
  end: number
  topOffset: number
  bottomOffset: number
}

function computeLayout(scrollTop: number, viewportHeight: number, numPages: number, pageWidth: number, pageHeights: number[]): WindowLayout {
  const heightAt = (i: number) => {
    const measured = pageHeights[i]
    return measured && measured > 0 ? measured : pageWidth * PAGE_ASPECT_RATIO
  }

  // top[i] = top edge of page i within the content column (excluding the
  // container's top padding); total = height of the full column, including the
  // margin below every page except the last.
  const top: number[] = new Array(numPages)
  const heights: number[] = new Array(numPages)
  let cursor = 0
  for (let i = 0; i < numPages; i++) {
    heights[i] = heightAt(i)
    top[i] = cursor
    cursor += heights[i] + (i < numPages - 1 ? PAGE_GAP : 0)
  }
  const total = cursor

  let start = 0
  for (let i = 0; i < numPages; i++) {
    if (top[i] + heights[i] > scrollTop - PAGE_PADDING - PAGE_GAP) {
      start = i
      break
    }
    start = i + 1
  }

  const viewportBottom = scrollTop + viewportHeight
  let end = start
  for (let i = start; i < numPages; i++) {
    if (top[i] > viewportBottom + PAGE_GAP) break
    end = i
  }

  start = Math.max(0, start - WINDOW_BUFFER)
  end = Math.min(numPages - 1, end + WINDOW_BUFFER)
  if (end < start) end = start
  if (scrollTop <= PAGE_PADDING) start = 0

  const topOffset = start === 0 ? 0 : top[start]
  const windowEnd = top[end] + heights[end]
  const bottomOffset = Math.max(0, total - windowEnd)
  return { start, end, topOffset, bottomOffset }
}

export const PdfViewer = memo(function PdfViewer({ pdfUrl, scale = 1, onScaleChange, enablePinchToResize = true, onLoadError, onDocumentReady, onPageCountChange, renderTextLayer = true, renderAnnotationLayer = true }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number>()
  const [containerWidth, setContainerWidth] = useState<number>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isBlurred, setIsBlurred] = useState(true)
  const [docLoaded, setDocLoaded] = useState(false)
  const [renderReady, setRenderReady] = useState(false)
  const [committedScale, setCommittedScale] = useState(scale)
  const [windowRange, setWindowRange] = useState<{ start: number; end: number } | null>(null)
  const [spacerHeights, setSpacerHeights] = useState<{ top: number; bottom: number }>({ top: 0, bottom: 0 })
  const containerRef = useRef<HTMLDivElement>(null)
  const scrollPositionRef = useRef(0)
  const pinchRef = useRef<{ initialDist: number; initialScale: number } | null>(null)
  const scaleRef = useRef(scale)
  const pinchEnabledRef = useRef(enablePinchToResize)
  const docLoadedRef = useRef(false)
  const numPagesRef = useRef<number | undefined>(undefined)
  const pageWidthRef = useRef<number | undefined>(undefined)
  const pageHeightsRef = useRef<number[]>([])
  const pageRefs = useRef<(HTMLDivElement | null)[]>([])
  const layoutRafRef = useRef<number | null>(null)
  const documentReadyFiredRef = useRef(false)
  const onDocumentReadyRef = useRef(onDocumentReady)
  const pdfUrlRef = useRef(pdfUrl)

  const pageWidth = containerWidth ? (containerWidth - 32) * committedScale : undefined
  const renderDpr = Math.min(window.devicePixelRatio || 1, MAX_RENDER_DPR)

  useEffect(() => {
    scaleRef.current = scale
    pinchEnabledRef.current = enablePinchToResize
  }, [scale, enablePinchToResize])

  useEffect(() => {
    onDocumentReadyRef.current = onDocumentReady
    pdfUrlRef.current = pdfUrl
  }, [onDocumentReady, pdfUrl])

  useEffect(() => {
    const timer = setTimeout(() => setCommittedScale(scale), 600)
    return () => clearTimeout(timer)
  }, [scale])

  useEffect(() => {
    numPagesRef.current = numPages
  }, [numPages])

  useEffect(() => {
    pageWidthRef.current = pageWidth
  }, [pageWidth])

  // When the rendered page dimensions change (zoom commit or container resize),
  // measured heights are stale — reset so we re-measure on the next render.
  useEffect(() => {
    pageHeightsRef.current = []
    pageRefs.current = []
    scheduleLayout()
  }, [committedScale, containerWidth])

  const scheduleLayout = useCallback(() => {
    if (layoutRafRef.current !== null) return
    layoutRafRef.current = requestAnimationFrame(() => {
      layoutRafRef.current = null
      const el = containerRef.current
      const num = numPagesRef.current
      const pw = pageWidthRef.current
      if (!el || !num || !pw) return
      if (num <= SMALL_DOC_PAGES) return
      const layout = computeLayout(el.scrollTop, el.clientHeight, num, pw, pageHeightsRef.current)
      setWindowRange((prev) =>
        prev && prev.start === layout.start && prev.end === layout.end ? prev : { start: layout.start, end: layout.end },
      )
      setSpacerHeights((prev) =>
        prev.top === layout.topOffset && prev.bottom === layout.bottomOffset ? prev : { top: layout.topOffset, bottom: layout.bottomOffset },
      )
    })
  }, [])

  const handleScroll = useCallback(() => {
    if (containerRef.current) {
      scrollPositionRef.current = containerRef.current.scrollTop
    }
    scheduleLayout()
  }, [scheduleLayout])

  // Reset before the browser paints the commit that swaps in the new
  // document: the <Document> remounts under the new file in the same commit,
  // and virtualization state from the previous document (page count, render
  // window, spacers) must not render against it — stale page indexes would
  // make react-pdf attempt pages that don't exist in the new document.
  // useLayoutEffect guarantees the reset lands before paint; a passive effect
  // would leave one stale frame.
  useLayoutEffect(() => {
    const el = containerRef.current
    if (el) {
      scrollPositionRef.current = el.scrollTop
      el.addEventListener("scroll", handleScroll, { passive: true })
    }
    setIsBlurred(true)
    setLoadFailed(false)
    setLoadError(null)
    setDocLoaded(false)
    setRenderReady(false)
    setNumPages(undefined)
    setWindowRange(null)
    setSpacerHeights({ top: 0, bottom: 0 })
    documentReadyFiredRef.current = false
    return () => {
      if (el) el.removeEventListener("scroll", handleScroll)
      if (layoutRafRef.current !== null) cancelAnimationFrame(layoutRafRef.current)
      layoutRafRef.current = null
    }
  }, [pdfUrl, handleScroll])

  useEffect(() => {
    docLoadedRef.current = docLoaded
  }, [docLoaded])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!docLoadedRef.current) {
        onLoadError?.()
        setLoadFailed(true)
      }
    }, 30000)
    return () => clearTimeout(timer)
  }, [pdfUrl, onLoadError])

  // The document can finish loading while the first page's canvas render is
  // still pending (slow on large PDFs). Don't claim the preview is ready, and
  // don't unblur, until a page has actually painted. If the render silently
  // stalls, fall back after a timeout so the preview never hangs. Never fall
  // back after a load failure — the error UI must stay authoritative.
  const markRenderReady = useCallback(() => {
    setRenderReady(true)
    setIsBlurred(false)
    if (!documentReadyFiredRef.current) {
      documentReadyFiredRef.current = true
      onDocumentReadyRef.current?.(pdfUrlRef.current)
    }
  }, [])

  useEffect(() => {
    if (!docLoaded || renderReady || loadFailed) return
    const timer = setTimeout(markRenderReady, FIRST_PAGE_RENDER_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [docLoaded, renderReady, loadFailed, markRenderReady])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    function onWheel(this: HTMLElement, e: WheelEvent) {
      if (!pinchEnabledRef.current) return
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const factor = e.deltaY > 0 ? 1 / 1.03 : 1.03
      const next = Math.max(0.25, Math.min(5, scaleRef.current * factor))
      onScaleChange?.(Math.round(next * 100) / 100)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [onScaleChange])

  const measurePage = useCallback((index: number) => {
    const el = pageRefs.current[index]
    if (!el) return
    const height = el.offsetHeight
    if (height > 0 && pageHeightsRef.current[index] !== height) {
      pageHeightsRef.current[index] = height
      scheduleLayout()
    }
  }, [scheduleLayout])

  // Any page that finishes rendering proves the render pipeline is healthy.
  // The first window is usually page 1, but after a scroll restore or a
  // windowed re-layout page 1 may be unmounted before it paints — waiting on
  // index 0 specifically would force a fallback-timeout delay.
  const handlePageRender = useCallback((index: number) => {
    measurePage(index)
    markRenderReady()
  }, [measurePage, markRenderReady])

  function onDocumentLoadSuccess({ numPages: count }: { numPages: number }) {
    setNumPages(count)
    onPageCountChange?.(count)
    setDocLoaded(true)
    setLoadFailed(false)
    pageHeightsRef.current = []
    pageRefs.current = []
    if (count > SMALL_DOC_PAGES) {
      setWindowRange({ start: 0, end: Math.min(count - 1, WINDOW_BUFFER) })
    } else {
      setWindowRange(null)
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (containerRef.current && scrollPositionRef.current > 0) {
          containerRef.current.scrollTop = scrollPositionRef.current
        }
        scheduleLayout()
      })
    })
  }

  function onDocumentLoadError(error: Error) {
    setIsBlurred(false)
    setDocLoaded(true)
    setLoadFailed(true)
    setLoadError(error.message || String(error))
    logger.error("PDF preview failed to load", { error: error.message, pdfUrl })
    onLoadError?.()
  }

  // Measure synchronously before first paint (so pages never render at the
  // PDF's intrinsic size), then keep tracking resizes.
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    const initialWidth = el.clientWidth
    if (initialWidth > 0) setContainerWidth(initialWidth)
    const observer = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect
      setContainerWidth(width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function handleTouchStart(e: React.TouchEvent) {
    if (!pinchEnabledRef.current) return
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      )
      pinchRef.current = { initialDist: Math.max(dist, 1), initialScale: scaleRef.current }
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (!pinchEnabledRef.current) return
    if (e.touches.length === 2 && pinchRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      )
      const ratio = Math.max(dist, 1) / pinchRef.current.initialDist
      const newScale = Math.max(0.25, Math.min(5, Math.round(pinchRef.current.initialScale * ratio * 100) / 100))
      onScaleChange?.(newScale)
    }
  }

  function handleTouchEnd() {
    pinchRef.current = null
  }

  if (loadFailed) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3 text-destructive text-center h-full min-h-[50vh]">
        <WarningCircleIcon className="size-10 text-muted-foreground" />
        <p className="text-sm font-medium text-foreground">Failed to load PDF preview</p>
        {loadError && (
          <p className="text-xs text-muted-foreground/70 font-mono max-w-xs break-words">
            {loadError}
          </p>
        )}
        <p className="text-xs text-muted-foreground max-w-xs">
          Check the browser console for details. You can try again or download the PDF to view it natively.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setLoadFailed(false)
            setLoadError(null)
            setDocLoaded(false)
            setIsBlurred(true)
            setRenderReady(false)
            documentReadyFiredRef.current = false
          }}
        >
          <ArrowCounterClockwiseIcon className="size-3.5" />
          Retry
        </Button>
      </div>
    )
  }

  const windowed = numPages && numPages > SMALL_DOC_PAGES && windowRange !== null
  // Visual bridge between zoom ticks and the committed canvas size: pages are
  // laid out at committedScale while the latest scale paints via this
  // transform. Fully state-driven — no imperative DOM writes that could get
  // stranded when a React update bails out.
  const zoomRatio = committedScale > 0 ? scale / committedScale : 1

  return (
    <div
      className="w-full h-full overflow-y-scroll overflow-x-hidden bg-transparent scroll-fade scroll-fade-4 relative"
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <motion.div
        animate={{ filter: isBlurred ? "blur(8px)" : "blur(0px)", opacity: isBlurred ? 0.55 : 1 }}
        transition={{ duration: 0.5, ease: [0.25, 0.1, 0.25, 1] }}
        style={{ transform: `scale(${zoomRatio})`, transformOrigin: "top center" }}
      >
        <Document
          file={pdfUrl}
          key={pdfUrl}
          onLoadSuccess={onDocumentLoadSuccess}
          onLoadError={onDocumentLoadError}
          externalLinkTarget="_blank"
          loading={null}
          className={cn("flex flex-col items-center py-4", !windowed && "gap-4")}
          error={
            <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3 text-destructive text-center h-full min-h-[50vh]">
              <WarningCircleIcon className="size-8" />
              <p className="text-sm font-medium">Failed to load preview</p>
            </div>
          }
        >
          {docLoaded && numPages && pageWidth !== undefined ? (
            windowed ? (
              <>
                {spacerHeights.top > 0 && (
                  <div style={{ height: spacerHeights.top }} aria-hidden="true" className="w-full shrink-0" />
                )}
                {Array.from(new Array(windowRange.end - windowRange.start + 1), (_, offset) => {
                  const index = windowRange.start + offset
                  const isLastRendered = index === windowRange.end
                  return (
                    <div
                      key={`page_${index + 1}`}
                      ref={(el) => {
                        pageRefs.current[index] = el
                      }}
                      style={{ width: pageWidth }}
                      className={cn("shadow-md bg-white rounded-2xl overflow-hidden shrink-0", !isLastRendered && "mb-4")}
                    >
                      <Page
                        pageNumber={index + 1}
                        width={pageWidth}
                        devicePixelRatio={renderDpr}
                        renderTextLayer={renderTextLayer}
                        renderAnnotationLayer={renderAnnotationLayer}
                        onRenderSuccess={() => handlePageRender(index)}
                        onRenderError={() => handlePageRender(index)}
                      />
                    </div>
                  )
                })}
                {spacerHeights.bottom > 0 && (
                  <div style={{ height: spacerHeights.bottom }} aria-hidden="true" className="w-full shrink-0" />
                )}
              </>
            ) : (
              Array.from(new Array(numPages || 0), (_, index) => (
                <div key={`page_${index + 1}`} style={{ width: pageWidth }} className="shadow-md bg-white rounded-2xl overflow-hidden shrink-0">
                  <Page
                    pageNumber={index + 1}
                    width={pageWidth}
                    devicePixelRatio={renderDpr}
                    renderTextLayer={renderTextLayer}
                    renderAnnotationLayer={renderAnnotationLayer}
                    onRenderSuccess={() => handlePageRender(index)}
                    onRenderError={() => handlePageRender(index)}
                  />
                </div>
              ))
            )
          ) : null}
        </Document>
      </motion.div>
      {!renderReady && !loadFailed && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10" role="status" aria-live="polite">
          <SpinnerGapIcon className="size-6 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      )}
    </div>
  )
})

import { useState, useRef, useEffect, useCallback } from "react"
import { Document, Page } from "react-pdf"
import { WarningCircleIcon, ArrowCounterClockwiseIcon } from "@phosphor-icons/react"
import { motion } from "motion/react"
import { Button } from "@/components/ui/button"
import { ensurePdfjsWorker } from "@/lib/pdfjs-setup"
import { logger } from "@/lib/client-logger"

ensurePdfjsWorker()

interface PdfViewerProps {
  pdfUrl: string
  scale?: number
  onScaleChange?: (scale: number) => void
  enablePinchToResize?: boolean
  onLoadError?: () => void
}

export function PdfViewer({ pdfUrl, scale = 1, onScaleChange, enablePinchToResize = false, onLoadError }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number>()
  const [containerWidth, setContainerWidth] = useState<number>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isBlurred, setIsBlurred] = useState(true)
  const [docLoaded, setDocLoaded] = useState(false)
  const [committedScale, setCommittedScale] = useState(scale)
  const containerRef = useRef<HTMLDivElement>(null)
  const scrollPositionRef = useRef(0)
  const pinchRef = useRef<{ initialDist: number; initialScale: number } | null>(null)
  const scaleRef = useRef(scale)
  const committedRef = useRef(scale)
  const pinchEnabledRef = useRef(enablePinchToResize)
  const docLoadedRef = useRef(false)

  useEffect(() => {
    scaleRef.current = scale
    committedRef.current = committedScale
    pinchEnabledRef.current = enablePinchToResize
  }, [scale, committedScale, enablePinchToResize])

  useEffect(() => {
    const timer = setTimeout(() => setCommittedScale(scale), 600)
    return () => clearTimeout(timer)
  }, [scale])

  function setRatio(ratio: number) {
    containerRef.current?.style.setProperty("--pdf-ratio", String(ratio))
  }

  useEffect(() => {
    setRatio(scale / committedScale)
  }, [scale, committedScale])

  const handleScroll = useCallback(() => {
    if (containerRef.current) {
      scrollPositionRef.current = containerRef.current.scrollTop
    }
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (el) {
      scrollPositionRef.current = el.scrollTop
      el.addEventListener("scroll", handleScroll, { passive: true })
    }
    setIsBlurred(true)
    setLoadFailed(false)
    setDocLoaded(false)
    return () => {
      if (el) el.removeEventListener("scroll", handleScroll)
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

  useEffect(() => {
    const el = containerRef.current!
    function onWheel(this: HTMLElement, e: WheelEvent) {
      if (!pinchEnabledRef.current) return
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const factor = e.deltaY > 0 ? 1 / 1.03 : 1.03
      const next = Math.max(0.25, Math.min(5, scaleRef.current * factor))
      el.style.setProperty("--pdf-ratio", String(next / committedRef.current))
      onScaleChange?.(Math.round(next * 100) / 100)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [onScaleChange])

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages)
    setDocLoaded(true)
    setLoadFailed(false)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsBlurred(false)
        if (containerRef.current && scrollPositionRef.current > 0) {
          containerRef.current.scrollTop = scrollPositionRef.current
        }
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

  useEffect(() => {
    if (!containerRef.current) return
    const observer = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect
      setContainerWidth(width)
    })
    observer.observe(containerRef.current)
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
      containerRef.current?.style.setProperty("--pdf-ratio", String(newScale / committedRef.current))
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
          }}
        >
          <ArrowCounterClockwiseIcon className="size-3.5" />
          Retry
        </Button>
      </div>
    )
  }

  return (
    <div
      className="w-full h-full overflow-y-scroll bg-transparent scroll-fade scroll-fade-4"
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <motion.div
        animate={{ filter: isBlurred ? "blur(8px)" : "blur(0px)", opacity: isBlurred ? 0.55 : 1 }}
        transition={{ duration: 0.5, ease: [0.25, 0.1, 0.25, 1] }}
        style={{ transform: `scale(var(--pdf-ratio, 1))`, transformOrigin: "top center" }}
      >
        <Document
          file={pdfUrl}
          key={pdfUrl}
          onLoadSuccess={onDocumentLoadSuccess}
          onLoadError={onDocumentLoadError}
          externalLinkTarget="_blank"
          loading={
            <div className="flex flex-col items-center gap-4 py-4 px-4">
              {Array.from(new Array(3), (_, i) => (
                <div
                  key={i}
                  className="w-full rounded-2xl bg-muted/50 animate-pulse"
                  style={{ height: i === 0 ? 260 : 180 }}
                />
              ))}
              <p className="text-xs text-muted-foreground mt-1">Loading PDF...</p>
            </div>
          }
          error={
            <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3 text-destructive text-center h-full min-h-[50vh]">
              <WarningCircleIcon className="size-8" />
              <p className="text-sm font-medium">Failed to load preview</p>
            </div>
          }
          className="flex flex-col items-center gap-4 py-4"
        >
          {docLoaded && Array.from(new Array(numPages || 0), (_, index) => (
            <div key={`page_${index + 1}`} className="shadow-md bg-white rounded-2xl overflow-hidden">
              <Page
                pageNumber={index + 1}
                width={containerWidth ? (containerWidth - 32) * committedScale : undefined}
                devicePixelRatio={1}
                renderTextLayer={false}
                renderAnnotationLayer={false}
              />
            </div>
          ))}
        </Document>
      </motion.div>
    </div>
  )
}

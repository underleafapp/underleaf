import { useState, useRef, useEffect } from "react"
import { Document, Page, pdfjs } from "react-pdf"
import { AlertCircle } from "lucide-react"
import { motion } from "motion/react"


pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString()

interface PdfFallbackViewerProps {
  pdfUrl: string
  onError?: () => void
  scale?: number
}

export function PdfFallbackViewer({ pdfUrl, onError, scale = 1 }: PdfFallbackViewerProps) {
  const [numPages, setNumPages] = useState<number>()
  const [containerWidth, setContainerWidth] = useState<number>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [isBlurred, setIsBlurred] = useState(true)
  const [docLoaded, setDocLoaded] = useState(false)
  const docKeyRef = useRef(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const scrollPositionRef = useRef(0)

  useEffect(() => {
    if (containerRef.current) {
      scrollPositionRef.current = containerRef.current.scrollTop
    }
    docKeyRef.current += 1
    setIsBlurred(true)
    setLoadFailed(false)
    setDocLoaded(false)
  }, [pdfUrl])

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

  function onDocumentLoadError() {
    setIsBlurred(false)
    setDocLoaded(true)
    setLoadFailed(true)
    onError?.()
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

  if (loadFailed) {
    return (
      <iframe
        src={`${pdfUrl}#toolbar=0`}
        className="w-full h-full border-none"
        title="PDF Preview"
      />
    )
  }

  return (
    <div className="w-full h-full overflow-y-scroll bg-muted/20" ref={containerRef}>
      <motion.div
        animate={{ filter: isBlurred ? "blur(8px)" : "blur(0px)", opacity: isBlurred ? 0.55 : 1 }}
        transition={{ duration: 0.5, ease: [0.25, 0.1, 0.25, 1] }}
      >
        <Document
          file={pdfUrl}
          key={docKeyRef.current}
          onLoadSuccess={onDocumentLoadSuccess}
          onLoadError={onDocumentLoadError}
          externalLinkTarget="_blank"
          loading={
            <div className="flex flex-col items-center gap-4 py-4 px-4">
              {numPages
                ? Array.from(new Array(Math.min(numPages, 3)), (_, i) => (
                    <div
                      key={i}
                      className="w-full rounded-lg bg-muted/50"
                      style={{ height: i === 0 ? 240 : 160 }}
                    />
                  ))
                : null}
            </div>
          }
          error={
            <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3 text-destructive text-center h-full min-h-[50vh]">
              <AlertCircle className="size-8" />
              <p className="text-sm font-medium">Failed to load preview</p>
            </div>
          }
          className="flex flex-col items-center gap-4 py-4"
        >
          {docLoaded && Array.from(new Array(numPages || 0), (_, index) => (
            <div key={`page_${index + 1}`} className="shadow-md bg-white rounded-lg overflow-hidden">
              <Page
                pageNumber={index + 1}
                width={containerWidth ? (containerWidth - 32) * scale : undefined}
              />
            </div>
          ))}
        </Document>
      </motion.div>
    </div>
  )
}

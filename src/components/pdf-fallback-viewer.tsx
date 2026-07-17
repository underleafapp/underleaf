import { useState, useRef, useEffect } from "react"
import { Document, Page, pdfjs } from "react-pdf"
import { Loader2, AlertCircle } from "lucide-react"

import "react-pdf/dist/Page/AnnotationLayer.css"
import "react-pdf/dist/Page/TextLayer.css"

// Set up the worker for PDF.js
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString()

interface PdfFallbackViewerProps {
  pdfUrl: string
}

export function PdfFallbackViewer({ pdfUrl }: PdfFallbackViewerProps) {
  const [numPages, setNumPages] = useState<number>()
  const [containerWidth, setContainerWidth] = useState<number>()
  const containerRef = useRef<HTMLDivElement>(null)

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages)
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

  return (
    <div className="w-full h-full overflow-y-auto bg-muted/20" ref={containerRef}>
      <Document
        file={pdfUrl}
        onLoadSuccess={onDocumentLoadSuccess}
        loading={
          <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3 text-muted-foreground h-full min-h-[50vh]">
            <Loader2 className="size-8 animate-spin" />
            <p className="text-sm">Loading preview...</p>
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
        {Array.from(new Array(numPages || 0), (_, index) => (
          <div key={`page_${index + 1}`} className="shadow-md bg-white">
            <Page
              pageNumber={index + 1}
              width={containerWidth ? containerWidth - 32 : undefined} // 16px padding on each side
            />
          </div>
        ))}
      </Document>
    </div>
  )
}

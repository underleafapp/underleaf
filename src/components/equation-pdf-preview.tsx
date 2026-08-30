import { useEffect, useRef, useState } from "react"
import { Document, Page } from "react-pdf"
import { useCompileStore } from "@/lib/compile-store"
import { ensurePdfjsWorker } from "@/lib/pdfjs-setup"

ensurePdfjsWorker()

interface EquationPdfPreviewProps {
  pdfBytes: Uint8Array<ArrayBuffer> | null
  width?: number
}

export function EquationPdfPreview({ pdfBytes, width = 500 }: EquationPdfPreviewProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const urlRef = useRef<string | null>(null)
  const engineStatus = useCompileStore((s) => s.engineStatus)
  const engineProgress = useCompileStore((s) => s.engineProgress)

  useEffect(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
    if (pdfBytes && pdfBytes.length > 0) {
      const blob = new Blob([pdfBytes], { type: "application/pdf" })
      const url = URL.createObjectURL(blob)
      urlRef.current = url
      setBlobUrl(url)
    } else {
      setBlobUrl(null)
    }
    return () => {
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current)
        urlRef.current = null
      }
    }
  }, [pdfBytes])

  if (!blobUrl) {
    const loadingEngine = engineStatus === "loading"
    const label = loadingEngine
      ? `Loading PDF engine…${engineProgress !== null ? ` ${Math.round(engineProgress * 100)}%` : ""}`
      : "Compiling preview..."
    return (
      <div className="flex items-center justify-center h-[60px] text-xs text-muted-foreground">
        {label}
      </div>
    )
  }

  return (
    <Document file={blobUrl}>
      <Page pageNumber={1} width={width} />
    </Document>
  )
}

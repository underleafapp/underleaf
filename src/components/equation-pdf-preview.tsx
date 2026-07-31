import { useEffect, useRef, useState } from "react"
import { pdfjs, Document, Page } from "react-pdf"

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"

interface EquationPdfPreviewProps {
  pdfBytes: Uint8Array<ArrayBuffer> | null
  width?: number
}

export function EquationPdfPreview({ pdfBytes, width = 500 }: EquationPdfPreviewProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const urlRef = useRef<string | null>(null)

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
    return (
      <div className="flex items-center justify-center h-[60px] text-xs text-muted-foreground">
        Compiling preview...
      </div>
    )
  }

  return (
    <Document file={blobUrl}>
      <Page pageNumber={1} width={width} />
    </Document>
  )
}

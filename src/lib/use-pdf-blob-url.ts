import { useState, useRef, useCallback, useEffect } from "react"

export function usePdfBlobUrl() {
  const [pdfUrl, setPdfUrlState] = useState<string | null>(null)
  const urlRef = useRef<string | null>(null)

  const revokeCurrent = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
  }, [])

  const setPdfBlob = useCallback((pdf: Uint8Array) => {
    revokeCurrent()
    const blob = new Blob([pdf], { type: "application/pdf" })
    const url = URL.createObjectURL(blob)
    urlRef.current = url
    setPdfUrlState(url)
    return url
  }, [revokeCurrent])

  const clearPdfUrl = useCallback(() => {
    revokeCurrent()
    setPdfUrlState(null)
  }, [revokeCurrent])

  useEffect(() => {
    return () => revokeCurrent()
  }, [revokeCurrent])

  return { pdfUrl, setPdfBlob, clearPdfUrl }
}

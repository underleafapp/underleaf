import { Loader2, FileText, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"

interface PdfPreviewProps {
  pdfUrl: string | null | undefined
  isCompiling: boolean
  error: string | null | undefined
  onCompile?: () => void
}
import { useState, useEffect } from "react"
import { PdfFallbackViewer } from "./pdf-fallback-viewer"

export function PdfPreview({ pdfUrl, isCompiling, error, onCompile }: PdfPreviewProps) {
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    // Basic check for mobile devices to determine if we should use the fallback PDF viewer
    // as iframes do not reliably render PDFs on mobile (especially Android)
    const checkMobile = () => {
      const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent
      return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent) || window.innerWidth < 768
    }
    
    setIsMobile(checkMobile())
    
    const handleResize = () => setIsMobile(checkMobile())
    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [])

  if (isCompiling) {
    return (
      <div className="flex-1 flex items-center justify-center bg-muted/20">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Loader2 className="size-8 animate-spin" />
          <p className="text-sm">Compiling PDF...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center bg-muted/20 p-6">
        <div className="flex flex-col items-center gap-3 text-destructive text-center">
          <AlertCircle className="size-8" />
          <p className="text-sm font-medium">Compilation failed</p>
          <p className="text-xs text-muted-foreground max-w-sm font-mono whitespace-pre-wrap">{error}</p>
        </div>
      </div>
    )
  }

  if (pdfUrl) {
    if (isMobile) {
      return <PdfFallbackViewer pdfUrl={pdfUrl} />
    }

    return (
      <iframe
        src={`${pdfUrl}#toolbar=0`}
        className="w-full h-full border-none"
        title="PDF Preview"
      />
    )
  }

  return (
    <div className="flex-1 flex items-center justify-center bg-muted/20">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <FileText className="size-10" />
        <p className="text-sm text-center">Click to preview your PDF</p>
        <Button variant="outline" onClick={onCompile} disabled={isCompiling} className="font-medium">
          {isCompiling ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
          {isCompiling ? "Compiling..." : "Generate PDF"}
        </Button>
      </div>
    </div>
  )
}

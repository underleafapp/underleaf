import { useState, useRef, useEffect } from "react"
import { FileText, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PdfFallbackViewer } from "./pdf-fallback-viewer"
import { DotGridSpotlight } from "./dot-grid-spotlight"
import { useTheme } from "@/lib/theme-provider"
import { motion, AnimatePresence } from "motion/react"

const MIN_COMPILE_MS = 1000

interface PdfPreviewProps {
  pdfUrl: string | null | undefined
  isCompiling: boolean
  error: string | null | undefined
  onCompile?: () => void
}

export function PdfPreview({ pdfUrl, isCompiling, error, onCompile }: PdfPreviewProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"

  const [showOverlay, setShowOverlay] = useState(false)
  const compileStartRef = useRef(0)
  const pendingReleaseRef = useRef(false)

  useEffect(() => {
    if (isCompiling) {
      compileStartRef.current = Date.now()
      pendingReleaseRef.current = false
      setShowOverlay(true)
    } else if (showOverlay) {
      const elapsed = Date.now() - compileStartRef.current
      const remaining = MIN_COMPILE_MS - elapsed
      if (remaining > 0) {
        pendingReleaseRef.current = true
        const timer = setTimeout(() => {
          if (pendingReleaseRef.current) {
            setShowOverlay(false)
          }
        }, remaining)
        return () => { clearTimeout(timer); pendingReleaseRef.current = false }
      } else {
        setShowOverlay(false)
      }
    }
  }, [isCompiling])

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

  return (
    <div className="flex-1 relative overflow-hidden bg-muted/20">
      {pdfUrl && (
        <div className="absolute inset-0">
          <PdfFallbackViewer pdfUrl={pdfUrl} />
        </div>
      )}

      <AnimatePresence>
        {showOverlay && (
          <motion.div
            key="compiling-overlay"
            className="absolute inset-0 z-10 bg-background"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: "easeOut" }}
          >
            <DotGridSpotlight
              dotColor={isDark ? "rgba(255, 255, 255, 0.04)" : "rgba(0, 0, 0, 0.06)"}
              activeDotColor={isDark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.14)"}
              spacing={14}
              baseRadius={1.2}
              activeRadius={2}
              interactionRadius={160}
              ambient
            />
          </motion.div>
        )}
      </AnimatePresence>

      {!pdfUrl && !showOverlay && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <FileText className="size-10" />
            <p className="text-sm text-center">Click to preview your PDF</p>
            <Button variant="outline" onClick={onCompile} className="font-medium">
              <FileText className="size-4" />
              Generate PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

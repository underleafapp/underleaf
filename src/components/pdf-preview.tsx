import { useState, useRef, useEffect, useLayoutEffect } from "react"
import { FileText, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PdfFallbackViewer } from "./pdf-fallback-viewer"
import { DotGridSpotlight } from "./dot-grid-spotlight"
import { useTheme } from "@/lib/theme-provider"
import { motion, AnimatePresence } from "motion/react"
import type { BlockCulprit } from "@/lib/compile-diagnostics"

const MIN_COMPILE_MS = 500

interface PdfPreviewProps {
  pdfUrl: string | null | undefined
  isCompiling: boolean
  compileKey: number
  error: string | null | undefined
  culprits?: BlockCulprit[] | null
  onCompile?: () => void
}

export function PdfPreview({ pdfUrl, isCompiling, compileKey, error, culprits, onCompile }: PdfPreviewProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"

  const [showOverlay, setShowOverlay] = useState(false)
  const compileStartRef = useRef(0)

  useLayoutEffect(() => {
    compileStartRef.current = Date.now()
    setShowOverlay(true)
  }, [compileKey])

  useEffect(() => {
    if (showOverlay && !isCompiling) {
      const elapsed = Date.now() - compileStartRef.current
      const remaining = Math.max(MIN_COMPILE_MS - elapsed, 0)
      const timer = setTimeout(() => setShowOverlay(false), remaining)
      return () => clearTimeout(timer)
    }
  }, [showOverlay, isCompiling])

  if (error && !isCompiling) {
    return (
      <div className="flex-1 flex items-center justify-center bg-muted/20 p-6">
        <div className="flex flex-col items-center gap-3 text-destructive text-center max-w-sm">
          <AlertCircle className="size-8" />
          <p className="text-sm font-medium">Compilation failed</p>
          <p className="text-xs text-muted-foreground font-mono whitespace-pre-wrap">{error}</p>
          {culprits && culprits.length > 0 && (
            <div className="w-full text-left space-y-1.5">
              <p className="text-xs font-medium text-destructive">
                {culprits.length} block{culprits.length > 1 ? "s" : ""} with errors:
              </p>
              {culprits.map((c) => (
                <div key={c.blockId} className="text-xs font-mono bg-destructive/5 rounded-md p-2 border border-destructive/10">
                  <span className="font-semibold">{c.blockName || c.blockType}</span>
                  <span className="text-muted-foreground">: {c.error}</span>
                </div>
              ))}
            </div>
          )}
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
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: "easeOut" }}
          >
            <DotGridSpotlight
              dotColor={isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)"}
              activeDotColor={isDark ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.14)"}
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

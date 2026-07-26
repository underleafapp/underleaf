import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react"
import {
  FileTextIcon, WarningCircleIcon, PlayIcon, DownloadSimpleIcon,   MagnifyingGlassPlusIcon,   MagnifyingGlassMinusIcon,
  SpinnerGapIcon, SparkleIcon, ArrowCounterClockwiseIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { PdfFallbackViewer } from "./pdf-fallback-viewer"
import { SourceView } from "./source-view"
import { CompileLogs } from "./compile-logs"
import { DotGridSpotlight } from "./dot-grid-spotlight"
import { useTheme } from "@/lib/theme-provider"
import { motion, AnimatePresence } from "motion/react"
import { cn } from "@/lib/utils"
import type { BlockCulprit } from "@/lib/compile-diagnostics"
import type { TypstDiagnostic } from "@/lib/typst"

const MIN_COMPILE_MS = 500
const ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2]

interface PdfPreviewProps {
  pdfUrl: string | null | undefined
  isCompiling: boolean
  isAiFixing?: boolean
  compileKey: number
  error: string | null | undefined
  culprits?: BlockCulprit[] | null
  onCompile?: () => void
  onFixWithAi?: () => void
  showSourceTab?: boolean
  sourceCode?: string
  title?: string
  diagnostics?: TypstDiagnostic[]
  elapsedMs?: number
  sheet?: boolean
  pinchToResize?: boolean
}

export function PdfPreview({
  pdfUrl, isCompiling, isAiFixing, compileKey, error, culprits, onCompile, onFixWithAi,
  showSourceTab, sourceCode, title, diagnostics, elapsedMs, sheet, pinchToResize,
}: PdfPreviewProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"

  const [showOverlay, setShowOverlay] = useState(false)
  const compileStartRef = useRef(0)
  const [previewTab, setPreviewTab] = useState("pdf")
  const [zoom, setZoom] = useState(1)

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

  const zoomIn = useCallback(() => {
    setZoom((z) => {
      const next = ZOOM_STEPS.find((step) => step > z)
      return next ?? z
    })
  }, [])

  const zoomOut = useCallback(() => {
    setZoom((z) => {
      const next = [...ZOOM_STEPS].reverse().find((step) => step < z)
      return next ?? z
    })
  }, [])

  const zoomReset = useCallback(() => setZoom(1), [])

  const handleDownloadPdf = useCallback(() => {
    if (!pdfUrl) return
    const a = document.createElement("a")
    a.href = pdfUrl
    a.download = `${title?.replace(/\s+/g, "_") || "document"}.pdf`
    a.click()
  }, [pdfUrl, title])

  const hasLogs = diagnostics && diagnostics.length > 0
  const hasSource = showSourceTab && sourceCode
  const hasError = error && !isCompiling

  const zoomControls = previewTab === "pdf" && (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={zoomOut}
        disabled={zoom <= ZOOM_STEPS[0]}
        title="Zoom out"
      >
        <MagnifyingGlassMinusIcon className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={zoomReset}
        className="min-w-[44px] px-1.5 text-[11px] font-medium"
        title="Reset zoom"
      >
        {Math.round(zoom * 100)}%
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={zoomIn}
        disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
        title="Zoom in"
      >
        <MagnifyingGlassPlusIcon className="size-3.5" />
      </Button>
    </div>
  )

  return (
    <Tabs value={previewTab} onValueChange={(v) => setPreviewTab(v)} className="flex flex-col h-full gap-0">
      <div className={cn(
        "flex items-center gap-2 px-3.5 pt-1.5 pb-2.5 shrink-0",
        sheet ? "min-h-[52px]" : "min-h-[48px]",
      )}>
        <Button
          onClick={onCompile}
          disabled={isCompiling}
          className="h-8 rounded-full px-4 text-xs font-normal gap-1.5 transition-all duration-200 bg-neutral-200/80 hover:bg-neutral-300/80 dark:bg-neutral-800/90 dark:hover:bg-neutral-700 text-foreground dark:text-white border-none shadow-none shrink-0 cursor-pointer disabled:opacity-50 active:scale-[0.98]"
        >
          {isCompiling ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <PlayIcon weight="regular" className="size-3.5 fill-current" />}
          {isCompiling ? "Compiling..." : "Compile"}
        </Button>
        <Button
          onClick={handleDownloadPdf}
          title="Download PDF"
          disabled={!pdfUrl}
          className="size-8 rounded-full p-0 flex items-center justify-center transition-all duration-200 bg-neutral-200/80 hover:bg-neutral-300/80 dark:bg-neutral-800/90 dark:hover:bg-neutral-700 text-foreground dark:text-white border-none shadow-none shrink-0 cursor-pointer disabled:opacity-50 active:scale-[0.98]"
        >
          <DownloadSimpleIcon weight="regular" className="size-3.5" />
        </Button>
        {(hasSource || hasLogs) && zoomControls}
        <div className="flex-1" />
        {hasSource || hasLogs ? (
          <TabsList variant="line" className="h-7">
            <TabsTrigger value="pdf" className="text-xs px-2">PDF</TabsTrigger>
            {hasSource && <TabsTrigger value="source" className="text-xs px-2">Source</TabsTrigger>}
            {hasLogs && (
              <TabsTrigger value="logs" className="text-xs px-2 relative">
                Logs
                <span className="ml-1 text-[10px] opacity-60">{diagnostics!.length}</span>
              </TabsTrigger>
            )}
          </TabsList>
        ) : (
          zoomControls
        )}
      </div>

      <TabsContent value="pdf" className="flex-1 flex flex-col min-h-0 outline-none relative overflow-hidden bg-transparent pt-4">
        {hasError ? (
          <div className="flex-1 flex items-center justify-center bg-transparent p-6">
            <div className="flex flex-col items-center gap-3 text-center max-w-sm">
              <WarningCircleIcon className="size-8 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Compilation failed</p>
              <p className="text-xs text-muted-foreground font-mono whitespace-pre-wrap">{error}</p>
              {culprits && culprits.length > 0 && (
                <div className="w-full text-left space-y-1.5">
                  <p className="text-xs font-medium text-foreground">
                    {culprits.length} block{culprits.length > 1 ? "s" : ""} with errors:
                  </p>
                  {culprits.map((c) => (
                    <div key={c.blockId} className="text-xs font-mono bg-muted/30 rounded-md p-2 border border-border/50">
                      <span className="font-semibold">{c.blockName || c.blockType}</span>
                      <span className="text-muted-foreground">: {c.error}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-2 flex items-center gap-2">
                {onCompile && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onCompile}
                    disabled={isCompiling}
                  >
                    {isCompiling ? (
                      <SpinnerGapIcon className="size-3.5 animate-spin" />
                    ) : (
                      <ArrowCounterClockwiseIcon className="size-3.5" />
                    )}
                  </Button>
                )}
                {onFixWithAi && !isCompiling && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onFixWithAi}
                    disabled={isAiFixing}
                    className="border-amber-500/30 text-amber-600 hover:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/20"
                  >
                    {isAiFixing ? (
                      <>
                        <SpinnerGapIcon className="size-3.5 animate-spin" data-icon="inline-start" />
                        Fixing with AI...
                      </>
                    ) : (
                      <>
                        <SparkleIcon className="size-3.5" data-icon="inline-start" />
                        Fix with AI
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : pdfUrl ? (
          <div className="absolute inset-0">
            <PdfFallbackViewer pdfUrl={pdfUrl} scale={zoom} onScaleChange={setZoom} enablePinchToResize={pinchToResize ?? false} />
          </div>
        ) : null}
        <AnimatePresence>
          {showOverlay && (
            <motion.div
              key="compiling-overlay"
              className="absolute inset-0 z-10 bg-transparent rounded-2xl overflow-hidden pointer-events-none"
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
        {!pdfUrl && !showOverlay && !hasError && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex flex-col items-center gap-3 text-muted-foreground">
              <FileTextIcon className="size-10" />
              <p className="text-sm text-center">Click to preview your PDF</p>
              <Button variant="default" size="sm" onClick={onCompile} className="rounded-full">
                <PlayIcon weight="regular" className="size-3.5 fill-current" />
                Generate PDF
              </Button>
            </div>
          </div>
        )}
      </TabsContent>

      {hasSource && (
        <TabsContent value="source" className="flex-1 flex flex-col min-h-0 outline-none overflow-hidden">
          <SourceView source={sourceCode!} title={title || ""} />
        </TabsContent>
      )}

      {hasLogs && (
        <TabsContent value="logs" className="flex-1 flex flex-col min-h-0 outline-none">
          <CompileLogs diagnostics={diagnostics!} elapsedMs={elapsedMs ?? 0} />
        </TabsContent>
      )}
    </Tabs>
  )
}

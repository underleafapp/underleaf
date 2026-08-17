import { lazy, Suspense, useState, useRef, useEffect, useLayoutEffect } from "react"
import {
  FileTextIcon, WarningCircleIcon, PlayIcon, MagnifyingGlassPlusIcon, MagnifyingGlassMinusIcon,
  SpinnerGapIcon, CursorIcon, ArrowCounterClockwiseIcon, ArrowSquareOutIcon,
  CaretDownIcon, DownloadSimpleIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { CompileLogs } from "./compile-logs"
import { DotGridSpotlight } from "./dot-grid-spotlight"
import { useTheme } from "@/lib/theme-provider"
import { useCompileStore } from "@/lib/compile-store"
import { useUploadStore, hasUploadingImages } from "@/lib/upload-store"
import { motion, AnimatePresence } from "motion/react"
import { cn } from "@/lib/utils"
import { isDesktop } from "@/lib/desktop-env"

const PdfViewer = lazy(() => import("./pdf-viewer").then((m) => ({ default: m.PdfViewer })))

const MIN_COMPILE_MS = 500
const ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2]

interface PdfPreviewProps {
  onCompile?: () => void
  onFixWithAi?: () => void
  onOpenFullSize?: () => void
  onDownload?: () => void
  onExportDocx?: () => void
  onExportMarkdown?: () => void
  onExportHtml?: () => void
  onExportUnderleaf?: () => void
  onPreviewReady?: (pdfUrl: string) => void
  sheet?: boolean
  pinchToResize?: boolean
}

export function PdfPreview({
  onCompile, onFixWithAi, onOpenFullSize, onDownload, onExportDocx, onExportMarkdown, onExportHtml, onExportUnderleaf, onPreviewReady,
  sheet, pinchToResize,
}: PdfPreviewProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const pdfUrl = useCompileStore((s) => s.pdfUrl)
  const compileKey = useCompileStore((s) => s.compileKey)
  const isCompiling = useCompileStore((s) => s.isCompiling)
  const isAiFixing = useCompileStore((s) => s.isAiFixing)
  const error = useCompileStore((s) => s.error)
  const culprits = useCompileStore((s) => s.culprits)
  const diagnostics = useCompileStore((s) => s.compileDiagnostics)
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads))
  const engineStatus = useCompileStore((s) => s.engineStatus)
  const engineProgress = useCompileStore((s) => s.engineProgress)

  const enginePercent = engineProgress !== null ? ` ${Math.round(engineProgress * 100)}%` : ""
  const preparingEngine = isCompiling && engineStatus === "loading"

  const toolbarRef = useRef<HTMLDivElement>(null)
  const [showOverlay, setShowOverlay] = useState(false)
  const compileStartRef = useRef(0)
  const [showLogs, setShowLogs] = useState(false)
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

  const zoomIn = () => {
    setZoom((z) => {
      const next = ZOOM_STEPS.find((step) => step > z)
      return next ?? z
    })
  }

  const zoomOut = () => {
    setZoom((z) => {
      const next = [...ZOOM_STEPS].reverse().find((step) => step < z)
      return next ?? z
    })
  }

  const zoomReset = () => setZoom(1)

  const hasLogs = diagnostics && diagnostics.length > 0
  const hasError = error && !isCompiling

  return (
    <div className="flex flex-col h-full gap-0">
      <div ref={toolbarRef} className={cn(
        "flex items-center gap-2 px-3.5 pt-1.5 pb-2.5 shrink-0 flex-wrap",
        sheet ? "min-h-[52px]" : "min-h-[48px]",
      )}>
        {sheet && (
        <div className="flex items-center shrink-0">
          <Button
            onClick={onCompile}
            disabled={isCompiling || isUploadingImages}
            className="h-8 px-4 text-xs font-normal gap-1.5 rounded-r-none shadow-sm shrink-0 cursor-pointer disabled:opacity-50 active:scale-[0.98]"
          >
            {(isUploadingImages || isCompiling) ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <PlayIcon weight="regular" className="size-3.5 fill-current" />}
            {isUploadingImages ? "Uploading images..." : preparingEngine ? "Preparing…" : isCompiling ? "Compiling..." : "Compile"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="default"
                  size="icon-sm"
                  disabled={isCompiling || isUploadingImages}
                  aria-label="More compile options"
                  className="h-8 rounded-l-none px-1.5 border-l border-primary-foreground/20 shadow-sm shrink-0 cursor-pointer disabled:opacity-50 active:scale-[0.98]"
                >
                  <CaretDownIcon weight="regular" className="size-3" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={onDownload}>
                <DownloadSimpleIcon className="size-4" />
                <span>Download PDF</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onExportDocx}>
                <FileTextIcon className="size-4" />
                <span>Export as Word</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportMarkdown}>
                <FileTextIcon className="size-4" />
                <span>Export as Markdown</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportHtml}>
                <FileTextIcon className="size-4" />
                <span>Export as HTML</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportUnderleaf}>
                <DownloadSimpleIcon className="size-4" />
                <span>Export as .underleaf</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        )}
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={zoomOut} disabled={zoom <= ZOOM_STEPS[0]} title="Zoom out">
            <MagnifyingGlassMinusIcon className="size-3.5" />
          </Button>
          <Button variant="ghost" size="default" onClick={zoomReset} className="min-w-[44px] px-1.5 text-[11px] font-medium" title="Reset zoom">
            {Math.round(zoom * 100)}%
          </Button>
          <Button variant="ghost" size="icon" onClick={zoomIn} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} title="Zoom in">
            <MagnifyingGlassPlusIcon className="size-3.5" />
          </Button>
        </div>
        {!isDesktop() && onOpenFullSize && (
          <>
            <div className="mx-1 h-5 w-px bg-border shrink-0" />
            <Button
              variant="ghost"
              size="icon"
              onClick={onOpenFullSize}
              title="Open full-size preview in a new tab"
              aria-label="Open full-size preview in a new tab"
              className="shrink-0"
            >
              <ArrowSquareOutIcon className="size-3.5" />
            </Button>
          </>
        )}
        {hasLogs && (
          <button
            type="button"
            onClick={() => setShowLogs(!showLogs)}
            className="text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer border-0 bg-transparent shrink-0"
          >
            {showLogs ? "Back to PDF" : `${diagnostics!.length} issue${diagnostics!.length !== 1 ? "s" : ""}`}
          </button>
        )}
        <div className="flex-1" />
      </div>

      {!showLogs ? (
        <div className="flex-1 flex flex-col min-h-0 outline-none relative overflow-hidden bg-transparent pt-4">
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
                    {culprits?.map((c) => (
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
                        disabled={isCompiling || isUploadingImages}
                        title="Retry"
                      >
                        {(isUploadingImages || isCompiling) ? (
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
                          <CursorIcon className="size-3.5" data-icon="inline-start" />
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
              <Suspense fallback={null}>
                <PdfViewer pdfUrl={pdfUrl} scale={zoom} onScaleChange={setZoom} enablePinchToResize={pinchToResize ?? true} onDocumentReady={onPreviewReady} />
              </Suspense>
            </div>
          ) : null}
          <AnimatePresence>
            {showOverlay && (
              <motion.div
                key="compiling-overlay"
                className="absolute inset-0 z-10 bg-transparent rounded-2xl overflow-hidden pointer-events-none mac:rounded-none"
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
                {preparingEngine && (
                  <div className="absolute inset-x-0 bottom-8 flex justify-center pointer-events-none">
                    <div className="flex items-center gap-2 rounded-full border border-border/60 bg-background/85 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur">
                      <SpinnerGapIcon className="size-3.5 animate-spin" />
                      <span>Preparing PDF engine…{enginePercent}</span>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          {!pdfUrl && !showOverlay && !hasError && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3 text-muted-foreground">
                <FileTextIcon className="size-10" />
                <p className="text-sm text-center">Click to preview your PDF</p>
                <Button variant="default" size="sm" onClick={onCompile} disabled={isUploadingImages} className="rounded-full">
                  {isUploadingImages ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <PlayIcon weight="regular" className="size-3.5 fill-current" />}
                  {isUploadingImages ? "Uploading images..." : "Generate PDF"}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0 outline-none">
          <CompileLogs />
        </div>
      )}
    </div>
  )
}

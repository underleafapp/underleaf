import { useState, useRef, useEffect, useLayoutEffect } from "react"
import {
  FileTextIcon, WarningCircleIcon, PlayIcon, DownloadSimpleIcon,   MagnifyingGlassPlusIcon,   MagnifyingGlassMinusIcon,
  SpinnerGapIcon, CursorIcon, ArrowCounterClockwiseIcon, ImageIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { PdfViewer } from "./pdf-viewer"
import { CompileLogs } from "./compile-logs"
import { DotGridSpotlight } from "./dot-grid-spotlight"
import { useTheme } from "@/lib/theme-provider"
import { useCompileStore } from "@/lib/compile-store"
import { useUploadStore, hasUploadingImages } from "@/lib/upload-store"
import { motion, AnimatePresence } from "motion/react"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import prettyBytes from "pretty-bytes"

const MIN_COMPILE_MS = 500
const ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2]

interface PdfPreviewProps {
  onCompile?: () => void
  onFixWithAi?: () => void
  title?: string
  sheet?: boolean
  pinchToResize?: boolean
  imageCompression?: { enabled: boolean; level?: number }
  onImageCompressionChange?: (c: { enabled: boolean; level?: number }) => void
}

export function PdfPreview({
  onCompile, onFixWithAi,
  title, sheet, pinchToResize,
  imageCompression, onImageCompressionChange,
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
  const uploads = useUploadStore((s) => s.uploads)
  const isUploadingImages = hasUploadingImages(uploads)

  const toolbarRef = useRef<HTMLDivElement>(null)
  const [showOverlay, setShowOverlay] = useState(false)
  const compileStartRef = useRef(0)
  const [previewTab, setPreviewTab] = useState("pdf")
  const [zoom, setZoom] = useState(1)
  const [isNarrow, setIsNarrow] = useState(false)

  useEffect(() => {
    const el = toolbarRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      setIsNarrow(entry.contentRect.width < 480)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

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

  const handleDownloadPdf = () => {
    if (!pdfUrl) return
    const a = document.createElement("a")
    a.href = pdfUrl
    a.download = `${title?.replace(/\s+/g, "_") || "document"}.pdf`
    a.click()
  }

  const hasLogs = diagnostics && diagnostics.length > 0
  const hasError = error && !isCompiling

  const [pdfSize, setPdfSize] = useState<number | null>(null)

  useEffect(() => {
    if (!pdfUrl) {
      setPdfSize(null)
      return
    }
    fetch(pdfUrl)
      .then((res) => res.ok ? res.blob() : Promise.reject())
      .then((blob) => setPdfSize(blob.size))
      .catch(() => setPdfSize(null))
  }, [pdfUrl])

  const zoomControls = previewTab === "pdf" && (sheet || isNarrow ? (
    <Popover>
      <PopoverTrigger render={
        <button type="button" className="h-8 rounded-full px-2 inline-flex items-center border-0 bg-neutral-200/80 hover:bg-neutral-300/80 dark:bg-neutral-800/90 dark:hover:bg-neutral-700 text-foreground dark:text-white cursor-pointer">
          <MagnifyingGlassPlusIcon className="size-3.5" />
        </button>
      } />
      <PopoverContent align="end" className="w-52 p-3">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">Zoom</span>
            <span className="text-muted-foreground">{Math.round(zoom * 100)}%</span>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button type="button"
              onClick={zoomOut}
              disabled={zoom <= ZOOM_STEPS[0]}
              className="size-8 rounded-full inline-flex items-center justify-center bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer border-0"
            >
              <MagnifyingGlassMinusIcon className="size-4" />
            </button>
            <button type="button"
              onClick={zoomReset}
              className="text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer border-0 bg-transparent"
            >
              Reset
            </button>
            <button type="button"
              onClick={zoomIn}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              className="size-8 rounded-full inline-flex items-center justify-center bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 disabled:opacity-30 cursor-pointer border-0"
            >
              <MagnifyingGlassPlusIcon className="size-4" />
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  ) : (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon-sm" onClick={zoomOut} disabled={zoom <= ZOOM_STEPS[0]} title="Zoom out">
        <MagnifyingGlassMinusIcon className="size-3.5" />
      </Button>
      <Button variant="ghost" size="sm" onClick={zoomReset} className="min-w-[44px] px-1.5 text-[11px] font-medium" title="Reset zoom">
        {Math.round(zoom * 100)}%
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={zoomIn} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} title="Zoom in">
        <MagnifyingGlassPlusIcon className="size-3.5" />
      </Button>
    </div>
  ))

  return (
    <Tabs value={previewTab} onValueChange={(v) => setPreviewTab(v)} className="flex flex-col h-full gap-0">
      <div ref={toolbarRef} className={cn(
        "flex items-center gap-2 px-3.5 pt-1.5 pb-2.5 shrink-0 flex-wrap",
        sheet ? "min-h-[52px]" : "min-h-[48px]",
      )}>
        <Button
          onClick={onCompile}
          disabled={isCompiling || isUploadingImages}
          className="h-8 rounded-full px-4 text-xs font-normal gap-1.5 transition-all duration-200 bg-neutral-200/80 hover:bg-neutral-300/80 dark:bg-neutral-800/90 dark:hover:bg-neutral-700 text-foreground dark:text-white border-none shadow-none shrink-0 cursor-pointer disabled:opacity-50 active:scale-[0.98]"
        >
          {(isUploadingImages || isCompiling) ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <PlayIcon weight="regular" className="size-3.5 fill-current" />}
          {isUploadingImages ? "Uploading images..." : isCompiling ? "Compiling..." : "Compile"}
        </Button>
        <Popover>
          <PopoverTrigger render={
            <button type="button"
              className={cn(
                "h-8 rounded-full px-2.5 text-xs font-normal gap-1.5 transition-all duration-200 shrink-0 cursor-pointer active:scale-[0.98] inline-flex items-center border-0",
                imageCompression?.enabled
                  ? "bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200"
                  : "bg-neutral-200/80 hover:bg-neutral-300/80 dark:bg-neutral-800/90 dark:hover:bg-neutral-700 text-foreground dark:text-white"
              )}
            >
              <ImageIcon weight="regular" className="size-3.5" />
              Compress
            </button>
          } />
          <PopoverContent align="end" className="w-64 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium">Compress Images</span>
              <button type="button"
                role="switch"
                aria-checked={imageCompression?.enabled ?? false}
                onClick={() => onImageCompressionChange?.({ enabled: !imageCompression?.enabled, level: imageCompression?.level ?? 70 })}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  imageCompression?.enabled ? "bg-amber-500" : "bg-neutral-300 dark:bg-neutral-600"
                )}
              >
                <span className={cn(
                  "pointer-events-none block size-4 rounded-full bg-white shadow-sm ring-0 transition-transform",
                  imageCompression?.enabled ? "translate-x-4" : "translate-x-0"
                )} />
              </button>
            </div>
            {imageCompression?.enabled && onImageCompressionChange && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Smaller</span>
                  <span className="font-medium text-foreground">{imageCompression.level ?? 70}</span>
                  <span>Quality</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={imageCompression.level ?? 70}
                  onChange={(e) => onImageCompressionChange({ enabled: true, level: parseInt(e.target.value) })}
                  className="w-full h-1.5 accent-amber-500 cursor-pointer rounded-full appearance-none bg-neutral-200 dark:bg-neutral-700 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-amber-500 [&::-webkit-slider-thumb]:shadow-sm"
                />
                <p className="text-[10px] text-muted-foreground/60">
                  Larger images get compressed more aggressively at the same setting.
                </p>
              </div>
            )}
          </PopoverContent>
        </Popover>
        <Button
          onClick={handleDownloadPdf}
          title={pdfSize ? `Download PDF (${prettyBytes(pdfSize)})` : "Download PDF"}
          disabled={!pdfUrl}
          className="h-8 rounded-full px-3 text-xs font-normal gap-1.5 transition-all duration-200 bg-neutral-200/80 hover:bg-neutral-300/80 dark:bg-neutral-800/90 dark:hover:bg-neutral-700 text-foreground dark:text-white border-none shadow-none shrink-0 cursor-pointer disabled:opacity-50 active:scale-[0.98]"
        >
          <DownloadSimpleIcon weight="regular" className="size-3.5" />
          {pdfSize ? prettyBytes(pdfSize) : "Download"}
        </Button>
        {hasLogs && zoomControls}
        <div className="flex-1" />
        {hasLogs ? (
          <TabsList variant="line" className="h-7">
            <TabsTrigger value="pdf" className="text-xs px-2">PDF</TabsTrigger>
            <TabsTrigger value="logs" className="text-xs px-2 relative">
              Logs
              <span className="ml-1 text-[10px] opacity-60">{diagnostics!.length}</span>
            </TabsTrigger>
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
            <PdfViewer key={pdfUrl} pdfUrl={pdfUrl} scale={zoom} onScaleChange={setZoom} enablePinchToResize={pinchToResize ?? false} />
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
              <Button variant="default" size="sm" onClick={onCompile} disabled={isUploadingImages} className="rounded-full">
                {isUploadingImages ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <PlayIcon weight="regular" className="size-3.5 fill-current" />}
                {isUploadingImages ? "Uploading images..." : "Generate PDF"}
              </Button>
            </div>
          </div>
        )}
      </TabsContent>

      {hasLogs && (
        <TabsContent value="logs" className="flex-1 flex flex-col min-h-0 outline-none">
          <CompileLogs />
        </TabsContent>
      )}
    </Tabs>
  )
}

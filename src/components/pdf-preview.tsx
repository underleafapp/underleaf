import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react"
import {
  FileText, AlertCircle, Play, Download, ZoomIn, ZoomOut, Maximize, Minimize,
  Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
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
  compileKey: number
  error: string | null | undefined
  culprits?: BlockCulprit[] | null
  onCompile?: () => void
  showSourceTab?: boolean
  sourceCode?: string
  title?: string
  diagnostics?: TypstDiagnostic[]
  elapsedMs?: number
  sheet?: boolean
}

export function PdfPreview({
  pdfUrl, isCompiling, compileKey, error, culprits, onCompile,
  showSourceTab, sourceCode, title, diagnostics, elapsedMs, sheet,
}: PdfPreviewProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"

  const [showOverlay, setShowOverlay] = useState(false)
  const compileStartRef = useRef(0)
  const [previewTab, setPreviewTab] = useState("pdf")
  const [zoom, setZoom] = useState(1)
  const [fullscreen, setFullscreen] = useState(false)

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

  const handleDownloadSource = useCallback(() => {
    if (!sourceCode) return
    const blob = new Blob([sourceCode], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${title?.toLowerCase().replace(/\s+/g, "_") || "document"}.typ`
    a.click()
    URL.revokeObjectURL(url)
  }, [sourceCode, title])

  const hasLogs = diagnostics && diagnostics.length > 0
  const hasSource = showSourceTab && sourceCode
  const hasError = error && !isCompiling

  const tabs = ["pdf", ...(hasSource ? ["source"] : []), ...(hasLogs ? ["logs"] : [])] as const
  if (tabs.length <= 1 && !hasError) {
    return (
      <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden bg-muted/20">
        {pdfUrl && (
          <div className="absolute inset-0">
            <PdfFallbackViewer pdfUrl={pdfUrl} scale={zoom} />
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

  const inner = (
    <Tabs value={previewTab} onValueChange={(v) => setPreviewTab(v)} className="flex flex-col h-full gap-0">
      <div className={cn(
        "flex items-center gap-2 px-3 border-b border-border/50 shrink-0",
        sheet ? "min-h-[52px]" : "min-h-[36px]",
      )}>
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
        <div className="flex-1" />
        {previewTab === "pdf" && (
          <div className="flex items-center gap-1 mr-1">
            <button
              onClick={zoomOut}
              disabled={zoom <= ZOOM_STEPS[0]}
              className="inline-flex size-6 items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30"
              title="Zoom out"
            >
              <ZoomOut className="size-3.5" />
            </button>
            <button
              onClick={zoomReset}
              className="inline-flex items-center justify-center min-w-[40px] h-6 rounded text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              onClick={zoomIn}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              className="inline-flex size-6 items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30"
              title="Zoom in"
            >
              <ZoomIn className="size-3.5" />
            </button>
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" />}>
            <Download className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={handleDownloadPdf}>
              <Download className="size-4" />
              Download PDF
            </DropdownMenuItem>
            {hasSource && (
              <DropdownMenuItem onClick={handleDownloadSource}>
                <FileText className="size-4" />
                Download Source
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon-xs" onClick={onCompile} disabled={isCompiling} title="Recompile">
          {isCompiling ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
        </Button>
        <Button variant="ghost" size="icon-xs" onClick={() => setFullscreen((f) => !f)} title={fullscreen ? "Exit fullscreen" : "Fullscreen"}>
          {fullscreen ? <Minimize className="size-3.5" /> : <Maximize className="size-3.5" />}
        </Button>
      </div>

      <TabsContent value="pdf" className="flex-1 flex flex-col min-h-0 outline-none relative overflow-hidden bg-muted/20">
        {hasError ? (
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
        ) : pdfUrl ? (
          <div className="absolute inset-0">
            <PdfFallbackViewer pdfUrl={pdfUrl} scale={zoom} />
          </div>
        ) : null}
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
        {!pdfUrl && !showOverlay && !hasError && (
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

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col">
        <div className="flex items-center justify-end gap-2 px-3 h-10 border-b shrink-0">
          <span className="text-xs text-muted-foreground mr-auto">Preview — {title || "Untitled"}</span>
          <Button variant="ghost" size="icon-xs" onClick={() => setFullscreen(false)}>
            <Minimize className="size-3.5" />
          </Button>
        </div>
        <div className="flex-1 min-h-0">
          {inner}
        </div>
      </div>
    )
  }

  return inner
}

"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import { CodeIcon, DownloadSimpleIcon, FilePdfIcon, SpinnerGapIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { PdfViewer } from "@/components/pdf-viewer"
import { compilePreparedPlateToPdf, preparePlateDocument } from "@/editor/export/typst/compile"
import { useDocumentStore } from "@/editor/document/store"
import { downloadBlob } from "@/lib/storage-adapter"
import { CompileError } from "@/lib/typst"
import { markPerformance } from "@/lib/performance"
import { cn } from "@/lib/utils"

interface PreviewCacheEntry {
  pdf: Uint8Array
  bytes: number
}

const previewCache = new Map<string, PreviewCacheEntry>()
const PREVIEW_CACHE_LIMIT = 3
const PREVIEW_CACHE_BYTES = 24 * 1024 * 1024
let previewCacheBytes = 0

function getCachedPdf(key: string): Uint8Array | null {
  const entry = previewCache.get(key)
  if (!entry) return null
  previewCache.delete(key)
  previewCache.set(key, entry)
  return entry.pdf
}

function cachePdf(key: string, pdf: Uint8Array): void {
  const existing = previewCache.get(key)
  if (existing) previewCacheBytes -= existing.bytes
  const owned = new Uint8Array(pdf.byteLength)
  owned.set(pdf)
  previewCache.set(key, { pdf: owned, bytes: owned.byteLength })
  previewCacheBytes += owned.byteLength
  while (previewCache.size > PREVIEW_CACHE_LIMIT || previewCacheBytes > PREVIEW_CACHE_BYTES) {
    const oldest = previewCache.keys().next().value
    if (oldest === undefined) break
    const removed = previewCache.get(oldest)
    previewCache.delete(oldest)
    previewCacheBytes -= removed?.bytes ?? 0
  }
}

function makePdfUrl(pdf: Uint8Array): string {
  return URL.createObjectURL(new Blob([pdf as unknown as BlobPart], { type: "application/pdf" }))
}

export interface PdfLivePreviewProps {
  editor: PlateEditor
  className?: string
}

export function PdfLivePreview({ editor, className }: PdfLivePreviewProps) {
  const title = useDocumentStore((s) => s.title) || "Untitled document"
  const publishing = useDocumentStore((s) => s.publishing)
  const variables = useDocumentStore((s) => s.variables)
  const globalRevision = useDocumentStore((s) => s.globalRevision)
  const [pdfBytes, setPdfBytes] = React.useState<Uint8Array | null>(null)
  const [pdfUrl, setPdfUrl] = React.useState<string | null>(null)
  const [compiling, setCompiling] = React.useState(false)
  const [errorText, setErrorText] = React.useState<string | null>(null)
  const [showSource, setShowSource] = React.useState(false)
  const [typstSource, setTypstSource] = React.useState("")
  const [scale, setScale] = React.useState(0.9)

  React.useEffect(() => {
    const controller = new AbortController()
    let active = true
    setCompiling(true)
    setErrorText(null)
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const prepared = await preparePlateDocument(editor.children as any, { title, publishing, variables }, controller.signal)
          if (!active || controller.signal.aborted) return
          setTypstSource(prepared.source)
          const cached = getCachedPdf(prepared.source)
          if (cached) {
            setPdfBytes(cached)
            setPdfUrl((previous) => {
              if (previous) URL.revokeObjectURL(previous)
              return makePdfUrl(cached)
            })
            markPerformance("underleaf.preview-ready", { cached: true })
            setCompiling(false)
            return
          }
          const result = await compilePreparedPlateToPdf(prepared, controller.signal)
          if (!active || controller.signal.aborted) return
          cachePdf(prepared.source, result.pdf)
          setPdfBytes(result.pdf)
          setPdfUrl((previous) => {
            if (previous) URL.revokeObjectURL(previous)
            return makePdfUrl(result.pdf)
          })
          markPerformance("underleaf.preview-ready", { cached: false, durationMs: result.elapsedMs })
          setCompiling(false)
        } catch (error) {
          if (!active || controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return
          setCompiling(false)
          setErrorText(error instanceof CompileError ? error.details || error.message : error instanceof Error ? error.message : "Compilation failed")
        }
      })()
    }, 400)
    return () => {
      active = false
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [editor, globalRevision, title, publishing, variables])

  React.useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl)
  }, [pdfUrl])

  const handleDownload = () => {
    if (!pdfBytes) {
      toast.error("PDF is compiling, please wait...")
      return
    }
    const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "document"}.pdf`
    downloadBlob(new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" }), filename)
    toast.success("Downloaded PDF")
  }

  return (
    <div className={cn("flex h-full flex-col border-l border-border/60 bg-muted/40 select-none", className)}>
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border/60 bg-background/80 px-3 text-xs backdrop-blur-xs">
        <div className="flex items-center gap-1.5">
          <FilePdfIcon className="size-4 text-rose-500" />
          <span className="font-medium text-foreground">Typst Live Preview</span>
          {compiling && <span className="ml-1 flex items-center gap-1 text-[11px] text-muted-foreground"><SpinnerGapIcon className="size-3 animate-spin text-primary" />Compiling…</span>}
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-xs" onClick={() => setShowSource((value) => !value)} title={showSource ? "Show PDF" : "View Typst source"}><CodeIcon className="size-3.5" /></Button>
          <Button size="xs" variant="outline" onClick={handleDownload} disabled={!pdfBytes || compiling} className="ml-0.5 gap-1"><DownloadSimpleIcon className="size-3.5" />Download</Button>
        </div>
      </div>
      {errorText && <div className="flex items-start gap-2 border-b border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive"><WarningCircleIcon className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold">Typst compilation failed</p><p className="break-words font-mono text-[11px] opacity-90">{errorText}</p></div></div>}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {showSource ? (
          <pre className="h-full w-full overflow-auto rounded-xl border border-border/80 bg-background/90 p-4 font-mono text-xs leading-relaxed select-text">{typstSource}</pre>
        ) : pdfUrl ? (
          <PdfViewer pdfUrl={pdfUrl} scale={scale} onScaleChange={setScale} renderTextLayer={false} renderAnnotationLayer={false} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center text-muted-foreground"><SpinnerGapIcon className="mb-3 size-8 animate-spin text-primary/60" /><p className="text-xs font-medium">Compiling Typst document…</p><p className="mt-1 max-w-xs text-[11px] text-muted-foreground/70">Your changes are compiled to PDF in real time via WebAssembly.</p></div>
        )}
      </div>
    </div>
  )
}

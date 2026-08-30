"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import { ArrowClockwiseIcon, SpinnerGapIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { PdfViewer } from "@/components/pdf-viewer"
import { compilePreparedPlateToPdf, preparePlateDocument } from "@/editor/export/typst/compile"
import { useDocumentStore } from "@/editor/document/store"
import { CompileError } from "@/lib/compile-errors"
import { markPerformance } from "@/lib/performance"
import { cn } from "@/lib/utils"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"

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

function compactHash(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

export interface PdfLivePreviewProps {
  editor: PlateEditor
  className?: string
  sidebarSurface?: boolean
}

export function PdfLivePreview({ editor, className, sidebarSurface = false }: PdfLivePreviewProps) {
  const title = useDocumentStore((s) => s.title) || "Untitled document"
  const publishing = useDocumentStore((s) => s.publishing)
  const variables = useDocumentStore((s) => s.variables)
  const globalRevision = useDocumentStore((s) => s.globalRevision)
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads))
  const [pdfUrl, setPdfUrl] = React.useState<string | null>(null)
  const [errorText, setErrorText] = React.useState<string | null>(null)
  const [scale, setScale] = React.useState(0.9)
  const [refreshToken, setRefreshToken] = React.useState(0)
  const firstCompileRef = React.useRef(true)
  const lastCompileStartRef = React.useRef(0)

  React.useEffect(() => {
    const controller = new AbortController()
    let active = true
    setErrorText(null)
    const elapsedSinceCompile = Date.now() - lastCompileStartRef.current
    const delay = firstCompileRef.current ? 0 : Math.max(1000, 5000 - elapsedSinceCompile)
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          firstCompileRef.current = false
          lastCompileStartRef.current = Date.now()
          const prepared = await preparePlateDocument(editor.children as any, { title, publishing, variables }, controller.signal)
          if (!active || controller.signal.aborted) return
          const cacheKey = compactHash(`${prepared.source}|${prepared.images.map((image) => `${image.id}:${image.file.name}:${image.file.size}:${image.file.lastModified}`).join(",")}`)
          const cached = getCachedPdf(cacheKey)
          if (cached) {
            setPdfUrl((previous) => {
              if (previous) URL.revokeObjectURL(previous)
              return makePdfUrl(cached)
            })
            markPerformance("underleaf.preview-ready", { cached: true })
            return
          }
          const result = await compilePreparedPlateToPdf(prepared, controller.signal)
          if (!active || controller.signal.aborted) return
          cachePdf(cacheKey, result.pdf)
          setPdfUrl((previous) => {
            if (previous) URL.revokeObjectURL(previous)
            return makePdfUrl(result.pdf)
          })
          markPerformance("underleaf.preview-ready", { cached: false, durationMs: result.elapsedMs })
        } catch (error) {
          if (!active || controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return
          setErrorText(error instanceof CompileError ? error.details || error.message : error instanceof Error ? error.message : "Compilation failed")
        }
      })()
    }, delay)
    return () => {
      active = false
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [editor, globalRevision, title, publishing, variables, isUploadingImages, refreshToken])

  React.useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl)
  }, [pdfUrl])

  return (
    <div className={cn("flex h-full flex-col border-l border-border/60 bg-muted/40", sidebarSurface && "bg-transparent", className)}>
      <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-3 py-1.5">
        <span className="text-[11px] font-medium text-muted-foreground">PDF preview</span>
        <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-background/60 hover:text-foreground" onClick={() => setRefreshToken((value) => value + 1)}>
          <ArrowClockwiseIcon className="size-3" /> Refresh
        </button>
      </div>
      {errorText && <div className="flex items-start gap-2 border-b border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive"><WarningCircleIcon className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold">Typst compilation failed</p><p className="break-words font-mono text-[11px] opacity-90">{errorText}</p></div></div>}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {pdfUrl ? (
          <PdfViewer pdfUrl={pdfUrl} scale={scale} onScaleChange={setScale} renderTextLayer={false} renderAnnotationLayer={false} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center text-muted-foreground"><SpinnerGapIcon className="mb-3 size-8 animate-spin text-primary/60" /><p className="text-xs font-medium">Preparing preview…</p><p className="mt-1 max-w-xs text-[11px] text-muted-foreground/70">Your changes update the preview automatically.</p></div>
        )}
      </div>
    </div>
  )
}

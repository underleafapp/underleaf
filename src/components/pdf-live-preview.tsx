"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import { ArrowClockwiseIcon, SpinnerGapIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { PdfViewer } from "@/components/pdf-viewer"
import { buildDocumentArtifact, compilePreparedPlateToPdf } from "@/editor/export/typst/compile"
import { useDocumentStore } from "@/editor/document/store"
import { CompileError } from "@/lib/compile-errors"
import { markPerformance } from "@/lib/performance"
import { cn } from "@/lib/utils"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"

function makePdfUrl(pdf: Uint8Array): string {
  return URL.createObjectURL(new Blob([pdf as unknown as BlobPart], { type: "application/pdf" }))
}

export interface PdfLivePreviewProps {
  editor: PlateEditor
  className?: string
  sidebarSurface?: boolean
  /** Hidden preview tabs keep their rendered result without recompiling. */
  active?: boolean
}

export function PdfLivePreview({ editor, className, sidebarSurface = false, active = true }: PdfLivePreviewProps) {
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
  const requestSequenceRef = React.useRef(0)

  React.useEffect(() => {
    if (!active) return

    const controller = new AbortController()
    let mounted = true
    const requestSequence = ++requestSequenceRef.current
    setErrorText(null)
    // Compile immediately on first display, then wait for a quiet editing
    // window. The previous schedule was based on the prior compile start,
    // which could leave the preview stale for several seconds after typing.
    const delay = firstCompileRef.current ? 0 : 650
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          firstCompileRef.current = false
          const prepared = await buildDocumentArtifact(editor.children as any, { title, publishing, variables }, controller.signal)
          if (!mounted || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return
          const result = await compilePreparedPlateToPdf(prepared, controller.signal)
          if (!mounted || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return
          setPdfUrl((previous) => {
            if (previous) {
              window.setTimeout(() => URL.revokeObjectURL(previous), 10_000)
            }
            return makePdfUrl(result.pdf)
          })
          markPerformance("underleaf.preview-ready", { durationMs: result.elapsedMs })
        } catch (error) {
          if (!mounted || controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return
          setErrorText(error instanceof CompileError ? error.details || error.message : error instanceof Error ? error.message : "Compilation failed")
        }
      })()
    }, delay)
    return () => {
      mounted = false
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [active, editor, globalRevision, title, publishing, variables, isUploadingImages, refreshToken])

  React.useEffect(() => () => {
    if (pdfUrl) {
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 10_000)
    }
  }, [pdfUrl])

  return (
    <div className={cn("flex h-full flex-col bg-muted/40", sidebarSurface && "bg-transparent", className)}>
      <div className="flex shrink-0 items-center justify-between px-3 py-1.5">
        <span className="text-[11px] font-medium text-muted-foreground">PDF preview</span>
        <button type="button" className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => setRefreshToken((value) => value + 1)}>
          <ArrowClockwiseIcon className="size-3" /> Refresh
        </button>
      </div>
      {errorText && <div className="flex items-start gap-2 bg-destructive/10 px-3 py-2 text-xs text-destructive"><WarningCircleIcon className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold">Typst compilation failed</p><p className="break-words font-mono text-[11px] opacity-90">{errorText}</p></div></div>}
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

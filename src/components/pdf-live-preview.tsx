"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { SpinnerGapIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { PdfViewer } from "@/components/pdf-viewer"
import { buildDocumentArtifact, compilePreparedPlateToPdf } from "@/editor/export/typst/compile"
import { useDocumentStore } from "@/editor/document/store"
import { CompileError, type TypstDiagnostic } from "@/lib/compile-errors"
import { PreviewDiagnostics, showEditorBlock } from "@/components/preview-diagnostics"
import {
  clearPreviewPerformance,
  createPreviewPerformance,
  finishPreviewPerformance,
  markPreviewArtifactReady,
  markPreviewPdfReady,
  startPreviewPerformance,
  type PreviewPerformanceTrace,
} from "@/lib/performance"
import { cn } from "@/lib/utils"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"

function makePdfUrl(pdf: Uint8Array): string {
  return URL.createObjectURL(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }))
}

export interface PdfLivePreviewProps {
  editor: PlateEditor
  className?: string
  sidebarSurface?: boolean
  /** Hidden preview tabs keep their rendered result without recompiling. */
  active?: boolean
  onShowEditor?: () => void
}

export function PdfLivePreview({ editor, className, sidebarSurface = false, active = true, onShowEditor }: PdfLivePreviewProps) {
  const title = useDocumentStore((s) => s.title) || "Untitled document"
  const publishing = useDocumentStore((s) => s.publishing)
  const variables = useDocumentStore((s) => s.variables)
  const globalRevision = useDocumentStore((s) => s.globalRevision)
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads))
  const [pdfUrl, setPdfUrl] = React.useState<string | null>(null)
  const [errorBlockId, setErrorBlockId] = React.useState<string | undefined>();
  const [errorText, setErrorText] = React.useState<string | null>(null)
  const [diagnostics, setDiagnostics] = React.useState<TypstDiagnostic[]>([])
  const [scale, setScale] = React.useState(0.9)
  const firstCompileRef = React.useRef(true)
  const requestSequenceRef = React.useRef(0)
  const activePreviewTraceRef = React.useRef<PreviewPerformanceTrace | null>(null)

  const handleDocumentReady = React.useCallback((readyPdfUrl: string) => {
    const trace = activePreviewTraceRef.current
    // A page from an older blob URL can finish rendering after a newer edit
    // has started. Only close the span for the URL that created it.
    if (!trace || trace.cancelled || trace.pdfUrl !== readyPdfUrl) return

    // react-pdf invokes onRenderSuccess after drawing the canvas. Waiting for
    // the next frame captures the browser's first paint boundary as closely as
    // the browser APIs allow without inspecting document content.
    const finish = () => {
      const current = activePreviewTraceRef.current
      if (current !== trace || trace.cancelled || trace.pdfUrl !== readyPdfUrl) return
      finishPreviewPerformance(trace)
    }
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(finish)
    } else {
      window.setTimeout(finish, 0)
    }
  }, [])

  React.useEffect(() => {
    if (!active) return

    const controller = new AbortController()
    let mounted = true
    const requestSequence = ++requestSequenceRef.current
    const trace = createPreviewPerformance(requestSequence)
    setErrorText(null)
    setErrorBlockId(undefined)
    // Compile immediately on first display, then wait for a quiet editing
    // window. The previous schedule was based on the prior compile start,
    // which could leave the preview stale for several seconds after typing.
    const delay = firstCompileRef.current ? 0 : 650
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          firstCompileRef.current = false
          activePreviewTraceRef.current = trace
          startPreviewPerformance(trace)
          const prepared = await buildDocumentArtifact(editor.children as Value, { title, publishing, variables }, controller.signal)
          if (!mounted || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return
          markPreviewArtifactReady(trace)
          const result = await compilePreparedPlateToPdf(prepared, controller.signal)
          if (!mounted || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return
          setDiagnostics(result.diagnostics)
          const nextPdfUrl = makePdfUrl(result.pdf)
          trace.pdfUrl = nextPdfUrl
          markPreviewPdfReady(trace)
          setPdfUrl((previous) => {
            if (previous) {
              window.setTimeout(() => URL.revokeObjectURL(previous), 10_000)
            }
            return nextPdfUrl
          })
        } catch (error) {
          if (!mounted || controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return
          if (activePreviewTraceRef.current === trace) activePreviewTraceRef.current = null
          clearPreviewPerformance(trace)
          const diagnostic = error instanceof CompileError ? error.diagnostics.find(item => item.severity === 'error') : undefined
          setErrorText(diagnostic?.message || (error instanceof CompileError ? error.details || error.message : 'The PDF could not be generated. Please try again.'))
          setErrorBlockId(diagnostic?.blockId)
          setDiagnostics(error instanceof CompileError ? error.diagnostics : [])
        }
      })()
    }, delay)
    return () => {
      mounted = false
      controller.abort()
      window.clearTimeout(timer)
      if (activePreviewTraceRef.current === trace) activePreviewTraceRef.current = null
      clearPreviewPerformance(trace)
    }
  }, [active, editor, globalRevision, title, publishing, variables, isUploadingImages])

  React.useEffect(() => () => {
    if (pdfUrl) {
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 10_000)
    }
  }, [pdfUrl])

  return (
    <div className={cn("flex h-full flex-col bg-muted/40", sidebarSurface && "bg-transparent", className)}>
      {errorText && <div className="flex items-start gap-2 bg-destructive/10 px-3 py-2 text-xs text-destructive"><WarningCircleIcon className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold">Typst compilation failed</p><p className="break-words font-mono text-[11px] opacity-90">{errorText}</p>{errorBlockId && <button type="button" className="mt-1 underline" onClick={() => showEditorBlock(editor, errorBlockId, onShowEditor)}>Show affected block</button>}</div></div>}
      <PreviewDiagnostics editor={editor} diagnostics={errorText ? diagnostics.filter(item => !(item.blockId === errorBlockId && item.message === errorText)) : diagnostics} onShowEditor={onShowEditor} />
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {pdfUrl ? (
          <PdfViewer pdfUrl={pdfUrl} scale={scale} onScaleChange={setScale} onDocumentReady={handleDocumentReady} renderTextLayer={false} renderAnnotationLayer={false} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center text-muted-foreground"><SpinnerGapIcon className="mb-3 size-8 animate-spin text-primary/60" /><p className="text-xs font-medium">Preparing preview…</p><p className="mt-1 max-w-xs text-[11px] text-muted-foreground/70">Your changes update the preview automatically.</p></div>
        )}
      </div>
    </div>
  )
}

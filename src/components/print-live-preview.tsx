"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, PrinterIcon, SpinnerGapIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { useDocumentStore } from "@/editor/document/store"
import { buildPrintView } from "@/editor/export/print/print-view"
import { CompileError, type TypstDiagnostic } from "@/lib/compile-errors"
import { PreviewDiagnostics, showEditorBlock } from "@/components/preview-diagnostics"
import { hasUploadingImages, useUploadStore } from "@/lib/upload-store"
import { cn } from "@/lib/utils"

const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.25, 1.5]

export interface PrintLivePreviewProps {
  editor: PlateEditor
  className?: string
  sidebarSurface?: boolean
  /** Hidden preview tabs keep their rendered result without rebuilding. */
  active?: boolean
  onShowEditor?: () => void
}

/**
 * The document as it prints: the print HTML the PDF is made from, shown in a
 * sandboxed frame. Clicking a block jumps to it in the editor; Print opens the
 * browser's print dialog, which saves the same PDF the CLI renders.
 */
export function PrintLivePreview({ editor, className, sidebarSurface = false, active = true, onShowEditor }: PrintLivePreviewProps) {
  const title = useDocumentStore((s) => s.title) || "Untitled document"
  const publishing = useDocumentStore((s) => s.publishing)
  const variables = useDocumentStore((s) => s.variables)
  const globalRevision = useDocumentStore((s) => s.globalRevision)
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads))
  const [html, setHtml] = React.useState<string | null>(null)
  const [errorText, setErrorText] = React.useState<string | null>(null)
  const [diagnostics, setDiagnostics] = React.useState<TypstDiagnostic[]>([])
  /** null fits the sheet to the pane's width. */
  const [zoomSetting, setZoomSetting] = React.useState<number | null>(null)
  const [fitZoom, setFitZoom] = React.useState(0.6)
  const [sheetPx, setSheetPx] = React.useState(794)
  const zoom = zoomSetting ?? fitZoom
  const frameRef = React.useRef<HTMLIFrameElement>(null)
  const scrollRef = React.useRef(0)
  const firstBuildRef = React.useRef(true)

  React.useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const delay = firstBuildRef.current ? 0 : 400
    const timer = window.setTimeout(() => {
      firstBuildRef.current = false
      void buildPrintView(editor.children as Value, { title, publishing, variables }, controller.signal).then((view) => {
        if (controller.signal.aborted) return
        scrollRef.current = frameRef.current?.contentWindow?.scrollY ?? scrollRef.current
        setErrorText(null)
        setDiagnostics(view.diagnostics)
        setSheetPx(view.sheetWidthPx)
        setHtml(view.html)
      }).catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return
        setErrorText(error instanceof CompileError ? error.details || error.message : "The preview could not be built. Please try again.")
        setDiagnostics(error instanceof CompileError ? error.diagnostics : [])
      })
    }, delay)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [active, editor, globalRevision, title, publishing, variables, isUploadingImages])

  const applyFrameState = React.useCallback(() => {
    const frame = frameRef.current
    const doc = frame?.contentDocument
    if (!doc) return
    doc.documentElement.style.zoom = String(zoom)
    frame.contentWindow?.scrollTo(0, scrollRef.current)
  }, [zoom])

  React.useEffect(() => { applyFrameState() }, [applyFrameState])

  React.useEffect(() => {
    const frame = frameRef.current
    if (!frame || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      // Sheet plus the 14px gutter on each side, minus a scrollbar's width.
      setFitZoom(Math.max(0.3, Math.min(1.5, (frame.clientWidth - 16) / (sheetPx + 28))))
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [html, sheetPx])

  const handleLoad = React.useCallback(() => {
    applyFrameState()
    const doc = frameRef.current?.contentDocument
    doc?.addEventListener("click", (event) => {
      const target = (event.target as Element | null)?.closest?.("[data-block-id]") as HTMLElement | null
      // The outermost block is the one the editor can select.
      let block = target
      while (block?.parentElement?.closest("[data-block-id]")) block = block.parentElement.closest("[data-block-id]") as HTMLElement
      const id = block?.dataset.blockId
      if (id) {
        event.preventDefault()
        showEditorBlock(editor, id, onShowEditor)
      }
    })
    frameRef.current?.contentWindow?.addEventListener("scroll", () => { scrollRef.current = frameRef.current?.contentWindow?.scrollY ?? 0 }, { passive: true })
  }, [applyFrameState, editor, onShowEditor])

  const stepZoom = (direction: 1 | -1) => {
    const index = ZOOM_STEPS.findIndex((step) => step >= zoom - 0.001)
    const next = ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, (index < 0 ? ZOOM_STEPS.length - 1 : index) + direction))]
    setZoomSetting(next)
  }

  return (
    <div className={cn("flex h-full flex-col bg-muted/40", sidebarSurface && "bg-transparent", className)}>
      {errorText && <div className="flex items-start gap-2 bg-destructive/10 px-3 py-2 text-xs text-destructive"><WarningCircleIcon className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold">The preview could not be built</p><p className="break-words text-[11px] opacity-90">{errorText}</p></div></div>}
      <PreviewDiagnostics editor={editor} diagnostics={diagnostics} onShowEditor={onShowEditor} />
      <div className="flex shrink-0 items-center justify-end gap-1 px-3 pt-2 text-muted-foreground">
        <button type="button" aria-label="Zoom out" className="rounded p-1 hover:bg-muted hover:text-foreground" onClick={() => stepZoom(-1)}><MagnifyingGlassMinusIcon className="size-4" /></button>
        <button type="button" title="Fit to width" className="w-10 rounded text-center text-[11px] tabular-nums hover:bg-muted hover:text-foreground" onClick={() => setZoomSetting(null)}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Zoom in" className="rounded p-1 hover:bg-muted hover:text-foreground" onClick={() => stepZoom(1)}><MagnifyingGlassPlusIcon className="size-4" /></button>
        <button type="button" aria-label="Print or save as PDF" title="Print or save as PDF" className="ml-1 rounded p-1 hover:bg-muted hover:text-foreground" disabled={!html} onClick={() => frameRef.current?.contentWindow?.print()}><PrinterIcon className="size-4" /></button>
      </div>
      <div className="min-h-0 flex-1 p-2">
        {html ? (
          <iframe
            ref={frameRef}
            title="Print preview"
            srcDoc={html}
            onLoad={handleLoad}
            // Document content is static markup; it gets no scripts, only same-origin access for zoom, clicks and print.
            sandbox="allow-same-origin allow-modals"
            className="size-full border-0 bg-transparent"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center text-muted-foreground"><SpinnerGapIcon className="mb-3 size-8 animate-spin text-primary/60" /><p className="text-xs font-medium">Preparing preview…</p><p className="mt-1 max-w-xs text-[11px] text-muted-foreground/70">Your changes update the preview automatically.</p></div>
        )}
      </div>
    </div>
  )
}

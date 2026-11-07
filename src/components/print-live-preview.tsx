"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, PrinterIcon, SpinnerGapIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { useDocumentStore } from "@/editor/document/store"
import { buildPrintView, PAGED_DESK_CSS } from "@/editor/export/print/print-view"
import { CompileError, type RenderDiagnostic } from "@/lib/compile-errors"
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
  const [ready, setReady] = React.useState(false)
  const [visible, setVisible] = React.useState(0)
  const [errorText, setErrorText] = React.useState<string | null>(null)
  const [diagnostics, setDiagnostics] = React.useState<RenderDiagnostic[]>([])
  /** null fits the sheet to the pane's width. */
  const [zoomSetting, setZoomSetting] = React.useState<number | null>(null)
  const [fitZoom, setFitZoom] = React.useState(0.6)
  const [sheetPx, setSheetPx] = React.useState(794)
  const zoom = zoomSetting ?? fitZoom
  // Two frames: the next version paginates in the hidden one, then they swap, so edits never flash a blank pane.
  const frameRefs = [React.useRef<HTMLIFrameElement>(null), React.useRef<HTMLIFrameElement>(null)]
  const visibleRef = React.useRef(0)
  const scrollRef = React.useRef(0)
  const firstBuildRef = React.useRef(true)
  const zoomRef = React.useRef(zoom)
  zoomRef.current = zoom

  const prepareFrame = React.useCallback((frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument
    if (!doc) return
    doc.documentElement.style.zoom = String(zoomRef.current)
    doc.addEventListener("click", (event) => {
      // Nothing in the preview navigates; a click on a block selects it in the editor.
      event.preventDefault()
      let block = (event.target as Element | null)?.closest?.("[data-block-id]") as HTMLElement | null
      while (block?.parentElement?.closest("[data-block-id]")) block = block.parentElement.closest("[data-block-id]") as HTMLElement
      const id = block?.dataset.blockId
      if (id) showEditorBlock(editor, id, onShowEditor)
    })
    frame.contentWindow?.addEventListener("scroll", () => {
      if (frame === frameRefs[visibleRef.current].current) scrollRef.current = frame.contentWindow?.scrollY ?? 0
    }, { passive: true })
  // frameRefs holds stable ref objects.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, onShowEditor])

  React.useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const delay = firstBuildRef.current ? 0 : 500
    const timer = window.setTimeout(() => {
      firstBuildRef.current = false
      void (async () => {
        try {
          const view = await buildPrintView(editor.children as Value, { title, publishing, variables }, controller.signal)
          const target = 1 - visibleRef.current
          const frame = frameRefs[target].current
          if (controller.signal.aborted || !frame) return
          try {
            const [{ paginateFrame }, bundle] = await Promise.all([
              import("@underleaf/document-export/print/paginate-pass"),
              // A relative path, not a bare specifier: Vite's dev dependency optimizer mangles bare `?raw` imports.
              import("../../node_modules/pagedjs/dist/paged.min.js?raw").then((module) => module.default),
            ])
            await paginateFrame(frame, view.html, bundle)
            const desk = frame.contentDocument?.createElement("style")
            if (desk) {
              desk.media = "screen"
              desk.textContent = PAGED_DESK_CSS
              frame.contentDocument?.head.append(desk)
            }
          } catch (error) {
            if (controller.signal.aborted) return
            // Without the paginator the frame still shows the document as one long sheet.
            console.warn("[print-preview] pagination failed", error)
            await new Promise<void>((resolve) => { frame.addEventListener("load", () => resolve(), { once: true }); frame.srcdoc = view.html })
          }
          if (controller.signal.aborted) return
          prepareFrame(frame)
          frame.contentWindow?.scrollTo(0, scrollRef.current)
          visibleRef.current = target
          setVisible(target)
          setReady(true)
          setErrorText(null)
          setDiagnostics(view.diagnostics)
          setSheetPx(view.sheetWidthPx)
        } catch (error) {
          if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return
          setErrorText(error instanceof CompileError ? error.details || error.message : "The preview could not be built. Please try again.")
          setDiagnostics(error instanceof CompileError ? error.diagnostics : [])
        }
      })()
    }, delay)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  // frameRefs holds stable ref objects.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, editor, globalRevision, title, publishing, variables, isUploadingImages, prepareFrame])

  React.useEffect(() => {
    for (const ref of frameRefs) {
      const doc = ref.current?.contentDocument
      if (doc?.documentElement) doc.documentElement.style.zoom = String(zoom)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, visible])

  React.useEffect(() => {
    const frame = frameRefs[0].current
    if (!frame || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      // Sheet plus the 14px gutter on each side, minus a scrollbar's width.
      setFitZoom(Math.max(0.3, Math.min(1.5, (frame.parentElement!.clientWidth - 16) / (sheetPx + 28))))
    })
    observer.observe(frame.parentElement!)
    return () => observer.disconnect()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetPx])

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
        <button type="button" aria-label="Print or save as PDF" title="Print or save as PDF" className="ml-1 rounded p-1 hover:bg-muted hover:text-foreground" disabled={!ready} onClick={() => frameRefs[visible].current?.contentWindow?.print()}><PrinterIcon className="size-4" /></button>
      </div>
      <div className="relative min-h-0 flex-1 p-2">
        {[0, 1].map((index) => (
          <iframe
            key={index}
            ref={frameRefs[index]}
            title={index === visible ? "Print preview" : "Print preview (updating)"}
            aria-hidden={index !== visible}
            // The content is markup Underleaf generated (no user scripts); Paged.js needs scripts and same-origin access to lay out pages.
            sandbox="allow-scripts allow-same-origin allow-modals"
            className={cn("absolute inset-2 size-[calc(100%-1rem)] border-0 bg-transparent", (index !== visible || !ready) && "invisible")}
          />
        ))}
        {!ready ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center text-muted-foreground"><SpinnerGapIcon className="mb-3 size-8 animate-spin text-primary/60" /><p className="text-xs font-medium">Preparing preview…</p><p className="mt-1 max-w-xs text-[11px] text-muted-foreground/70">Your changes update the preview automatically.</p></div>
        ) : null}
      </div>
    </div>
  )
}

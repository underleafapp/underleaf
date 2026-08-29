import { Suspense, lazy, useEffect, useRef, useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import {
  ArrowCounterClockwiseIcon,
  DownloadSimpleIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { SignInDialog } from "@/components/sign-in-dialog"
import { submitCompile, warmTypst } from "@/lib/api"
import { getStorage, downloadBlob } from "@/lib/storage-adapter"
import { loadDocumentV2 } from "@/editor/document/storage"
import { compilePlateToPdf } from "@/editor/export/typst/compile"
import { CompileError } from "@/lib/typst"
import { reportCompileError } from "@/lib/report-compile"
import { Analytics } from "@/lib/analytics"
import { useAuth } from "@/lib/auth"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import { useCompileStore } from "@/lib/compile-store"
import type { Value } from "platejs"

const PdfViewer = lazy(() => import("@/components/pdf-viewer").then((m) => ({ default: m.PdfViewer })))

const DEFAULT_PAGE_TITLE = "Underleaf · Beautiful Documents"
const ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2]

export const Route = createFileRoute("/preview")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string } = {}
    if (typeof search.draft === "string" && search.draft.length > 0) result.draft = search.draft
    return result
  },
  component: PreviewRoute,
})

function PreviewRoute() {
  const { draft } = Route.useSearch()
  return <PreviewPage draftId={draft} />
}

interface PreviewError {
  heading: string
  message: string
  detail?: string
}

function formatError(err: unknown): PreviewError {
  if (err instanceof CompileError) {
    return {
      heading: "Compilation failed",
      message: err.message,
      detail: err.details,
    }
  }
  const message = err instanceof Error ? err.message : String(err)
  return { heading: "Failed to load preview", message }
}

export function PreviewPage({ draftId }: { draftId?: string }) {
  const [busy, setBusy] = useState<"loading" | "compiling" | null>("loading")
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [error, setError] = useState<PreviewError | null>(null)
  const [title, setTitle] = useState("")
  const [zoom, setZoom] = useState(1)
  const [retryKey, setRetryKey] = useState(0)
  const [signInOpen, setSignInOpen] = useState(false)

  const { user } = useAuth()
  const userPlan = user?.plan ?? "anonymous"
  const engineStatus = useCompileStore((s) => s.engineStatus)
  const engineProgress = useCompileStore((s) => s.engineProgress)
  const preparingEngine = busy === "compiling" && engineStatus === "loading"
  const enginePercent = engineProgress !== null ? ` ${Math.round(engineProgress * 100)}%` : ""
  const statusLabel = preparingEngine
    ? `Preparing PDF engine…${enginePercent}`
    : busy === "compiling"
      ? "Compiling…"
      : "Loading…"

  const urlRef = useRef<string | null>(null)
  const pdfBytesRef = useRef<Uint8Array<ArrayBuffer> | null>(null)

  useEffect(() => {
    // Warm the Typst WASM compiler only when the preview page is actually
    // mounted — never at module scope, so a plain visit to the app does not
    // trigger a multi-megabyte CDN fetch.
    warmTypst()
  }, [])

  useEffect(() => {
    if (!draftId) {
      setBusy(null)
      setError({
        heading: "No document specified",
        message: "Open a document in the editor and use the full-size preview button to view it here.",
      })
      return
    }

    let cancelled = false
    setBusy("loading")
    setError(null)
    setTitle("")
    setPdfUrl(null)
    pdfBytesRef.current = null
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }

    ;(async () => {
      try {
        const v2Result = await loadDocumentV2(draftId)
        if (cancelled) return

        let pdfBytes: Uint8Array<ArrayBuffer>
        let safeTitle: string

        if (v2Result.ok) {
          setBusy("compiling")
          const res = await compilePlateToPdf(v2Result.document.content as unknown as Value, {
            publishing: v2Result.document.publishing,
            variables: v2Result.document.variables,
          })
          if (cancelled) return
          pdfBytes = res.pdf
          safeTitle = v2Result.document.title || "Untitled Document"
        } else if (v2Result.reason === "legacy-format") {
          const draft = await getStorage().load(draftId)
          if (cancelled) return
          if (!draft) {
            setBusy(null)
            setError({
              heading: "Document not found",
              message: `No document with id “${draftId}” was found. It may have been deleted, or you may not have access to it.`,
            })
            return
          }
          setBusy("compiling")
          const result = await submitCompile(draft.title, draft.blocks, draft.pdfOptions, draft.variables)
          if (cancelled) return
          pdfBytes = result.pdf
          safeTitle = typeof draft.title === "string" ? draft.title : "Untitled Document"
        } else if (v2Result.reason === "not-found") {
          setBusy(null)
          setError({
            heading: "Document not found",
            message: `No document with id “${draftId}” was found. It may have been deleted, or you may not have access to it.`,
          })
          return
        } else {
          throw new Error(v2Result.reason === "network" ? v2Result.message : "Failed to load document")
        }

        const blob = new Blob([pdfBytes], { type: "application/pdf" })
        const url = URL.createObjectURL(blob)
        urlRef.current = url
        pdfBytesRef.current = pdfBytes
        document.title = `${safeTitle} · Preview`
        setTitle(safeTitle)
        setPdfUrl(url)
        setBusy(null)
      } catch (err) {
        if (cancelled) return
        if (err instanceof CompileError) {
          reportCompileError(err)
        } else {
          logger.error("[preview] failed to load or compile draft", { error: err instanceof Error ? err.message : String(err) })
          captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "preview" })
        }
        setBusy(null)
        setError(formatError(err))
      }
    })()

    return () => {
      cancelled = true
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current)
        urlRef.current = null
      }
    }
  }, [draftId, retryKey])

  useEffect(() => {
    return () => {
      document.title = DEFAULT_PAGE_TITLE
    }
  }, [])

  const handleDownload = () => {
    if (userPlan === "anonymous") {
      Analytics.downloadSignInRequired()
      setSignInOpen(true)
      return
    }
    if (!pdfBytesRef.current) return
    const blob = new Blob([pdfBytesRef.current], { type: "application/pdf" })
    downloadBlob(blob, `${title.replace(/\s+/g, "_") || "document"}.pdf`)
    Analytics.previewFullSizeDownloaded()
  }

  const zoomIn = () => {
    setZoom((z) => ZOOM_STEPS.find((step) => step > z) ?? z)
  }

  const zoomOut = () => {
    setZoom((z) => [...ZOOM_STEPS].reverse().find((step) => step < z) ?? z)
  }

  const zoomReset = () => setZoom(1)

  const recompile = () => setRetryKey((k) => k + 1)

  return (
    <div className="flex flex-col h-dvh bg-background">
      <header className="flex items-center gap-1.5 px-3.5 py-2 border-b border-border/60 bg-background/95 backdrop-blur shrink-0 flex-wrap">
        {title && (
          <span className="text-sm font-medium truncate max-w-[40vw] min-w-0">{title}</span>
        )}
        <div className="flex-1 min-w-2" />
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={zoomOut}
            disabled={!pdfUrl || zoom <= ZOOM_STEPS[0]}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <MagnifyingGlassMinusIcon className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={zoomReset}
            disabled={!pdfUrl}
            className="min-w-[44px] px-1.5 text-[11px] font-medium"
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={zoomIn}
            disabled={!pdfUrl || zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <MagnifyingGlassPlusIcon className="size-3.5" />
          </Button>
        </div>
        <div className="mx-1 h-5 w-px bg-border shrink-0" />
        <Button
          variant="ghost"
          size="sm"
          onClick={recompile}
          disabled={!pdfUrl || busy !== null}
          className="gap-1 shrink-0"
          title="Recompile preview"
        >
          {busy === "compiling" ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <ArrowCounterClockwiseIcon className="size-3.5" />}
          {busy === "compiling" ? (preparingEngine ? "Preparing…" : "Compiling…") : "Recompile"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleDownload}
          disabled={!pdfUrl}
          className="gap-1 shrink-0"
          title="Download PDF"
        >
          <DownloadSimpleIcon className="size-3.5" />
          Download
        </Button>
      </header>

      <main className="flex-1 min-h-0">
        {error ? (
          <div className="h-full flex items-center justify-center p-6">
            <div className="flex flex-col items-center gap-3 text-center max-w-md">
              <WarningCircleIcon className="size-10 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">{error.heading}</p>
              <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{error.message}</p>
              {error.detail && (
                <pre className="w-full max-h-48 overflow-auto text-left text-[11px] leading-relaxed font-mono text-muted-foreground bg-muted/30 border border-border/50 rounded-lg p-3 whitespace-pre-wrap break-words">
                  {error.detail}
                </pre>
              )}
              <div className="mt-2 flex items-center gap-2">
                {draftId && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRetryKey((k) => k + 1)}
                    className="gap-1"
                    title="Retry"
                  >
                    <ArrowCounterClockwiseIcon className="size-3.5" />
                    Retry
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : pdfUrl ? (
          <Suspense fallback={null}>
            <PdfViewer key={pdfUrl} pdfUrl={pdfUrl} scale={zoom} onScaleChange={setZoom} />
          </Suspense>
        ) : (
          <div
            className="h-full flex flex-col items-center justify-center gap-3 text-muted-foreground"
            role="status"
            aria-busy="true"
            aria-label={busy === "compiling" ? "Compiling preview" : "Loading document"}
          >
            <SpinnerGapIcon className="size-8 animate-spin" />
            <p className="text-sm">{statusLabel}</p>
          </div>
        )}
      </main>

      <SignInDialog
        open={signInOpen}
        onOpenChange={setSignInOpen}
        title="Sign in to download"
        description="Sign in to download the PDF."
      />
    </div>
  )
}

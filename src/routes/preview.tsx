import { Suspense, useEffect, useRef, useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import {
  ArrowCounterClockwiseIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  PrinterIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import {
  FeatureLoading,
  lazyFeature,
  prefetchFeature,
} from "@/components/feature-boundary"
import { useAuth } from "@/lib/auth"
import { logger } from "@/lib/client-logger"
import { CompileError } from "@/lib/compile-errors"
import type { Value } from "platejs"

const loadSignInDialog = () =>
  import("@/components/sign-in-dialog").then((m) => ({ default: m.SignInDialog }))
const SignInDialog = lazyFeature(loadSignInDialog)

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
}

function formatError(err: unknown): PreviewError {
  if (err instanceof CompileError) {
    return {
      heading: "Preview failed",
      message: err.kind === "validation" || err.kind === "render"
        ? "Check the document content and try again."
        : "The preview could not be built. Please try again.",
    }
  }
  return { heading: "Failed to load preview", message: "The preview could not be opened. Please try again." }
}

/** Full-size print view of a saved document; Print saves the same PDF the CLI renders. */
export function PreviewPage({ draftId }: { draftId?: string }) {
  const [busy, setBusy] = useState<"loading" | "building" | null>("loading")
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState<PreviewError | null>(null)
  const [title, setTitle] = useState("")
  const [zoom, setZoom] = useState(1)
  const [retryKey, setRetryKey] = useState(0)
  const [signInOpen, setSignInOpen] = useState(false)
  const frameRef = useRef<HTMLIFrameElement>(null)

  const { user } = useAuth()
  const userPlan = user?.plan ?? "anonymous"
  const statusLabel = busy === "building" ? "Preparing preview…" : "Loading…"

  useEffect(() => {
    setHtml(null)
    setTitle("")
    document.title = DEFAULT_PAGE_TITLE
    if (!draftId) {
      setBusy(null)
      setError({
        heading: "No document specified",
        message: "Open a document in the editor and use the full-size preview button to view it here.",
      })
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setBusy("loading")
    setError(null)

    ;(async () => {
      try {
        const [{ loadDocumentV2 }, { buildPrintView }] = await Promise.all([
          import("@/editor/document/storage"),
          import("@/editor/export/print/print-view"),
        ])
        const v2Result = await loadDocumentV2(draftId, { signal: controller.signal })
        if (cancelled || controller.signal.aborted) return

        if (!v2Result.ok) {
          setBusy(null)
          if (v2Result.reason === "legacy-format") {
            setError({
              heading: "Legacy document format",
              message: "This document uses an unsupported legacy format. Underleaf does not migrate old documents.",
            })
            return
          }
          if (v2Result.reason === "not-found") {
            setError({
              heading: "Document not found",
              message: "The document may have been deleted, or you may not have access to it.",
            })
            return
          }
          throw new Error("Failed to load document")
        }

        setBusy("building")
        const safeTitle = v2Result.document.title || "Untitled Document"
        const view = await buildPrintView(v2Result.document.content as Value, {
          title: safeTitle,
          publishing: v2Result.document.publishing,
          variables: v2Result.document.variables,
        }, controller.signal)
        if (cancelled) return
        document.title = `${safeTitle} · Preview`
        setTitle(safeTitle)
        setHtml(view.html)
        setBusy(null)
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return
        logger.error("[preview] failed to load or build draft", { error: err instanceof Error ? err.message : String(err) })
        if (!(err instanceof CompileError)) {
          void import("@/lib/sentry").then(({ captureSentryException }) => captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "preview" }))
        }
        setBusy(null)
        setError(formatError(err))
      }
    })()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [draftId, retryKey])

  useEffect(() => {
    return () => {
      document.title = DEFAULT_PAGE_TITLE
    }
  }, [])

  useEffect(() => {
    const doc = frameRef.current?.contentDocument
    if (doc) doc.documentElement.style.zoom = String(zoom)
  }, [zoom, html])

  const handlePrint = () => {
    if (userPlan === "anonymous") {
      void import("@/lib/analytics").then(({ Analytics }) => Analytics.downloadSignInRequired())
      setSignInOpen(true)
      return
    }
    frameRef.current?.contentWindow?.print()
    void import("@/lib/analytics")
      .then(({ Analytics }) => Analytics.previewFullSizeDownloaded())
      .catch(() => undefined)
  }

  const zoomIn = () => {
    setZoom((z) => ZOOM_STEPS.find((step) => step > z) ?? z)
  }

  const zoomOut = () => {
    setZoom((z) => [...ZOOM_STEPS].reverse().find((step) => step < z) ?? z)
  }

  const zoomReset = () => setZoom(1)

  const rebuild = () => setRetryKey((k) => k + 1)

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
            disabled={!html || zoom <= ZOOM_STEPS[0]}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <MagnifyingGlassMinusIcon className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={zoomReset}
            disabled={!html}
            className="min-w-[44px] px-1.5 text-[11px] font-medium"
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={zoomIn}
            disabled={!html || zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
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
          onClick={rebuild}
          disabled={!html || busy !== null}
          className="gap-1 shrink-0"
          title="Rebuild preview"
        >
          {busy === "building" ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <ArrowCounterClockwiseIcon className="size-3.5" />}
          {busy === "building" ? "Preparing…" : "Refresh"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={handlePrint}
          onMouseEnter={() => {
            if (userPlan === "anonymous") prefetchFeature(loadSignInDialog)
          }}
          disabled={!html}
          className="gap-1 shrink-0"
          title="Print or save as PDF"
        >
          <PrinterIcon className="size-3.5" />
          Save PDF
        </Button>
      </header>

      <main className="flex-1 min-h-0">
        {error ? (
          <div className="h-full flex items-center justify-center p-6">
            <div className="flex flex-col items-center gap-3 text-center max-w-md">
              <WarningCircleIcon className="size-10 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">{error.heading}</p>
              <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{error.message}</p>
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
        ) : html ? (
          <iframe
            ref={frameRef}
            title="Print preview"
            srcDoc={html}
            onLoad={() => {
              const doc = frameRef.current?.contentDocument
              if (doc) doc.documentElement.style.zoom = String(zoom)
            }}
            // Document content is static markup; it gets no scripts, only same-origin access for zoom and print.
            sandbox="allow-same-origin allow-modals"
            className="size-full border-0 bg-transparent"
          />
        ) : (
          <div
            className="h-full flex flex-col items-center justify-center gap-3 text-muted-foreground"
            role="status"
            aria-busy="true"
            aria-label={busy === "building" ? "Preparing preview" : "Loading document"}
          >
            <SpinnerGapIcon className="size-8 animate-spin" />
            <p className="text-sm">{statusLabel}</p>
          </div>
        )}
      </main>

      {signInOpen && (
        <Suspense fallback={<FeatureLoading className="sr-only" label="Loading sign-in dialog…" />}>
          <SignInDialog
            open={signInOpen}
            onOpenChange={setSignInOpen}
            title="Sign in to download"
            description="Sign in to save the PDF."
          />
        </Suspense>
      )}
    </div>
  )
}

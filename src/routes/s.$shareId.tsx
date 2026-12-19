import { lazy, Suspense } from "react"
import { createFileRoute } from "@tanstack/react-router"

import { ErrorBoundary } from "@/components/error-boundary"

// Loaded with the editor's own chunk (see the export in document-editor-page.tsx).
const SharedDocumentPage = lazy(() => import("@/components/document-editor-page").then((module) => ({ default: module.SharedDocumentPage })))

/** A document someone shared: read-only and continuous, for anyone with the link (packages/accounts). */
export const Route = createFileRoute("/s/$shareId")({
  component: SharedRoute,
})

function SharedRoute() {
  const { shareId } = Route.useParams()
  return (
    <ErrorBoundary>
      <Suspense fallback={<div className="min-h-dvh bg-desk" />}>
        <SharedDocumentPage shareId={shareId} />
      </Suspense>
    </ErrorBoundary>
  )
}

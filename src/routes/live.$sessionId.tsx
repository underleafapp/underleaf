import { createFileRoute } from "@tanstack/react-router"

import { DocumentEditorPage } from "@/components/document-editor-page"
import { ErrorBoundary } from "@/components/error-boundary"

/** A local file opened in the editor through `underleaf open`. */
export const Route = createFileRoute("/live/$sessionId")({
  component: LiveSessionPage,
})

function LiveSessionPage() {
  const { sessionId } = Route.useParams()
  return (
    <ErrorBoundary>
      <DocumentEditorPage source={{ kind: "live", sessionId }} />
    </ErrorBoundary>
  )
}

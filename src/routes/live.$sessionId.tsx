import { createFileRoute, redirect } from "@tanstack/react-router"

import { DocumentEditorPage } from "@/components/document-editor-page"
import { ErrorBoundary } from "@/components/error-boundary"
import { getInitialAuthCheck } from "@/lib/auth"

/** A local file opened in the editor through `underleaf open`. */
export const Route = createFileRoute("/live/$sessionId")({
  beforeLoad: async () => {
    const user = await getInitialAuthCheck()
    if (!user) throw redirect({ to: "/" })
  },
  component: LiveSessionPage,
})

function LiveSessionPage() {
  const { sessionId } = Route.useParams()
  return (
    <ErrorBoundary>
      <DocumentEditorPage liveSessionId={sessionId} />
    </ErrorBoundary>
  )
}

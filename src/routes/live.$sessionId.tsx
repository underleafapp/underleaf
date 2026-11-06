import { createFileRoute, redirect } from "@tanstack/react-router"

import { DocumentEditorPage } from "@/components/document-editor-page"
import { ErrorBoundary } from "@/components/error-boundary"
import { getInitialAuthCheck } from "@/lib/auth"
import { isLocalMode } from "@/lib/product-mode"

/** A local file opened in the local editor through `underleaf open`; no account is needed. */
export const Route = createFileRoute("/live/$sessionId")({
  beforeLoad: async () => {
    if (isLocalMode()) return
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

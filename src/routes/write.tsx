import { createFileRoute } from "@tanstack/react-router"

import { DocumentEditorPage } from "@/components/document-editor-page"
import { ErrorBoundary } from "@/components/error-boundary"

/** The editor on the website, without the app: one draft kept in this browser. */
export const Route = createFileRoute("/write")({
  component: BrowserEditorPage,
})

function BrowserEditorPage() {
  return (
    <ErrorBoundary>
      <DocumentEditorPage source={{ kind: "browser" }} />
    </ErrorBoundary>
  )
}

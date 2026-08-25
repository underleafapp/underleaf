import { createFileRoute } from "@tanstack/react-router"

import { DocumentEditorPage } from "@/components/document-editor-page"

export const Route = createFileRoute("/compose")({
  component: ComposePage,
})

function ComposePage() {
  return <DocumentEditorPage />
}

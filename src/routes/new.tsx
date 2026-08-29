import { createFileRoute } from "@tanstack/react-router"

import { DocumentEditorPage } from "@/components/document-editor-page"
import { ErrorBoundary } from "@/components/error-boundary"

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string; template?: string; upgrade?: string; folder?: string; isNew?: boolean } = {}
    if (typeof search.draft === "string") result.draft = search.draft
    if (typeof search.template === "string") result.template = search.template
    if (typeof search.upgrade === "string") result.upgrade = search.upgrade
    if (typeof search.folder === "string") result.folder = search.folder
    if (search.isNew === true || search.isNew === "true" || search.isNew === 1 || search.isNew === "1") result.isNew = true
    return result
  },
  component: NewAssignmentWrapper,
})

/**
 * The main document route. Entirely V2: the Plate editor owns content and
 * history, persistence writes `editor.children` directly (see
 * src/editor/document). The legacy Block[] workspace — TipTap block editors,
 * manual selection/drag/slash state, the permanent PDF pane — was removed in
 * the Plate-native migration; export/AI/publishing surfaces return through
 * the dedicated editor/export phases.
 */
function NewAssignment() {
  return <DocumentEditorPage />
}

function NewAssignmentWrapper() {
  return (
    <ErrorBoundary>
      <NewAssignment />
    </ErrorBoundary>
  )
}

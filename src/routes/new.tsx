import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useCallback } from "react"

import { DocumentEditorPage } from "@/components/document-editor-page"
import { ErrorBoundary } from "@/components/error-boundary"

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string; template?: string; upgrade?: string; folder?: string; session?: string; isNew?: boolean } = {}
    if (typeof search.draft === "string") result.draft = search.draft
    if (typeof search.template === "string") result.template = search.template
    if (typeof search.upgrade === "string") result.upgrade = search.upgrade
    if (typeof search.folder === "string") result.folder = search.folder
    if (typeof search.session === "string") result.session = search.session
    if (search.isNew === true || search.isNew === "true" || search.isNew === 1 || search.isNew === "1") result.isNew = true
    return result
  },
  component: NewAssignmentWrapper,
})

/**
 * The main document route. Entirely V2: the Plate editor owns content and
 * history, persistence writes `editor.children` directly (see
 * src/editor/document). Legacy formats are rejected at the storage boundary;
 * export, AI and publishing operate on the live Plate value.
 */
function NewAssignment() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const handleDraftIdChange = useCallback(
    (draftId: string) => {
      void navigate({
        to: "/new",
        search: (previous) => ({
          ...previous,
          draft: draftId,
          isNew: undefined,
          template: undefined,
        }),
        replace: true,
      })
    },
    [navigate],
  )

  return (
    <DocumentEditorPage
      selectedDraftId={search.draft}
      templateId={search.template}
      folderId={search.folder}
      sessionId={search.session ?? null}
      isNew={search.isNew}
      onDraftIdChange={handleDraftIdChange}
    />
  )
}

function NewAssignmentWrapper() {
  return (
    <ErrorBoundary>
      <NewAssignment />
    </ErrorBoundary>
  )
}

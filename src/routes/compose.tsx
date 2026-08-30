import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useCallback, useEffect } from "react"

import { DocumentEditorPage } from "@/components/document-editor-page"

export const Route = createFileRoute("/compose")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string; template?: string; folder?: string; isNew?: boolean } = {}
    if (typeof search.draft === "string") result.draft = search.draft
    if (typeof search.template === "string") result.template = search.template
    if (typeof search.folder === "string") result.folder = search.folder
    if (search.isNew === true || search.isNew === "true" || search.isNew === 1 || search.isNew === "1") result.isNew = true
    return result
  },
  component: ComposePage,
})

function ComposePage() {
  const navigate = useNavigate()
  const search = Route.useSearch()

  useEffect(() => {
    // Start loading the isolated Typst engine while the document and editor
    // are hydrating. The worker owns the compiler, so this does not create a
    // competing main-thread WASM instance and makes the first preview fast.
    void import("@/editor/export/typst/worker-client")
      .then(({ warmTypstWorker }) => warmTypstWorker())
      .catch(() => undefined)
  }, [])

  const handleDraftIdChange = useCallback(
    (draftId: string) => {
      void navigate({
        to: "/compose",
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
      isNew={search.isNew}
      onDraftIdChange={handleDraftIdChange}
    />
  )
}

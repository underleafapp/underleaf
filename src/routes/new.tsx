import { createFileRoute, redirect, useNavigate, useBlocker, useLocation } from "@tanstack/react-router"
import { useCallback } from "react"

import { DocumentEditorPage } from "@/components/document-editor-page"
import { ErrorBoundary } from "@/components/error-boundary"
import { useDocumentStore } from "@/editor/document/store"
import { flushDocumentBeforeSwitch } from "@/editor/document/document-switch-lifecycle"
import { getInitialAuthCheck } from "@/lib/auth"
import { isDesktop } from "@/lib/desktop-env"

export const Route = createFileRoute("/new")({
  beforeLoad: async () => {
    if (isDesktop()) return
    const user = await getInitialAuthCheck()
    if (!user) throw redirect({ to: "/" })
  },
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string; template?: string; upgrade?: string; session?: string; isNew?: boolean } = {}
    if (typeof search.draft === "string") result.draft = search.draft
    if (typeof search.template === "string") result.template = search.template
    if (typeof search.upgrade === "string") result.upgrade = search.upgrade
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
  const hash = useLocation({ select: (location) => location.hash })
  useBlocker({
    enableBeforeUnload: false, // the persistence owner handles repository-specific close protection
    shouldBlockFn: async ({ current, next }) => {
      if (next.pathname === current.pathname && (next.search as { draft?: string }).draft === (current.search as { draft?: string }).draft) return false
      const state = useDocumentStore.getState()
      if (!state.id || state.errorReason || state.globalRevision === state.savedRevision) return false
      return !(await flushDocumentBeforeSwitch(state.id))
    },
  })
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
        hash,
        replace: true,
      })
    },
    [navigate, hash],
  )

  return (
    <DocumentEditorPage
      selectedDraftId={search.draft}
      templateId={search.template}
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

import { useCallback } from "react"

import "katex/dist/katex.min.css"

import { Plate } from "platejs/react"

import { Editor, EditorContainer } from "@/components/ui/editor"
import { useUnderleafEditor } from "@/editor/create-editor"
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from "@/editor/document/use-document"

/**
 * The primary Underleaf editing surface: a V2 UnderleafDocument hydrated into
 * a Plate editor. Both document routes (/new and /compose) render this page.
 *
 * The editor owns content (`editor.children`); this component owns metadata
 * UI (title, save status) only. Export/AI/publishing surfaces attach here in
 * later phases of the Plate-native migration.
 */
export function DocumentEditorPage() {
  const document = useDocument()

  if (!document.isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading document…
      </div>
    )
  }

  if (document.errorReason === "legacy-format") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background px-6 text-center">
        <p className="text-sm font-medium text-foreground">Legacy document format</p>
        <p className="max-w-md text-sm text-muted-foreground">
          This document was created with an older Underleaf format. The new
          Plate-native editor cannot load it; reopen it after the format
          migration, or start a new document.
        </p>
      </div>
    )
  }

  if (document.errorReason) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background px-6 text-center">
        <p className="text-sm font-medium text-foreground">Unable to open document</p>
        <p className="max-w-md text-sm text-muted-foreground">
          The document could not be loaded because its saved format is invalid
          or the network request failed.
        </p>
      </div>
    )
  }

  return <DocumentEditor document={document} />
}

function DocumentEditor({ document }: { document: UseDocumentResult }) {
  const editor = useUnderleafEditor({ value: document.initialContent ?? [{ type: "p", children: [{ text: "" }] }] })
  const { onValueChange } = useDocumentAutosave(editor)

  const handleTitleChange = useCallback((title: string) => {
    document.setTitle(title.slice(0, 500))
  }, [document])

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto w-full max-w-[900px] px-6 py-10">
        <div className="mb-6 flex items-start justify-between gap-4">
          <input
            value={document.title}
            onChange={(event) => handleTitleChange(event.target.value)}
            aria-label="Document title"
            placeholder="Untitled document"
            className="w-full border-0 bg-transparent p-0 text-5xl font-bold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/35"
          />
          <span
            aria-live="polite"
            className="mt-3 shrink-0 text-xs text-muted-foreground"
            title="Save status"
          >
            {document.saveStatus === "saved"
              ? "Saved"
              : document.saveStatus === "saving"
                ? "Saving…"
                : document.saveStatus === "error"
                  ? "Save failed"
                  : null}
          </span>
        </div>
        <Plate editor={editor} onValueChange={onValueChange}>
          <EditorContainer>
            <Editor variant="default" placeholder="Start writing…" spellCheck />
          </EditorContainer>
        </Plate>
      </div>
    </div>
  )
}

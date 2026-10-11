import { useCallback } from "react"
import type { PlateEditor } from "platejs/react"

import { createEditorDocumentToolPort } from "./editor-port"
import { useLiveDocumentTools } from "./use-live-document-tools"

interface LiveDocumentToolsProps {
  editor: PlateEditor
  documentId: string
  saveBarrier: () => Promise<{ success: boolean; version: number }>
}

/** Loaded only when the top-level browser can expose this document to agents. */
export function LiveDocumentTools({ editor, documentId, saveBarrier }: LiveDocumentToolsProps) {
  const createPort = useCallback((canEdit: () => boolean) => createEditorDocumentToolPort({
    editor,
    documentId,
    saveBarrier,
    canEdit,
  }), [documentId, editor, saveBarrier])
  useLiveDocumentTools(documentId, createPort)
  return null
}

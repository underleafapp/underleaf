import { useCallback, useMemo } from "react"
import type { PlateEditor } from "platejs/react"

import { createEditorDocumentToolPort } from "./editor-port"
import { useRegisterCommands, type Command } from "@/components/command-menu-context"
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
  const tools = useLiveDocumentTools(documentId, createPort)
  const commands = useMemo<Command[]>(() => [{
    id: "stop-external-agent-work",
    label: "Stop external agent work",
    description: "Cancel pending document operations from the connected assistant",
    keywords: ["codex", "stop", "cancel", "external", "agent"],
    disabled: tools.activity?.status !== "running",
    onSelect: tools.stop,
  }], [tools.activity?.status, tools.stop])
  useRegisterCommands("External agents", commands)
  return null
}

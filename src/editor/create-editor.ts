import type { Value } from "platejs"

import { usePlateEditor } from "platejs/react"

import { EditorKit } from "./editor-kit"

export interface CreateUnderleafEditorOptions {
  value?: Value
}

/**
 * Options shared by every Underleaf editor instance: the canonical kit plus
 * persistent node ids for every block (domain identity for comments, AI,
 * source maps and diagnostics — never Slate paths).
 */
export function underleafEditorOptions(
  options: CreateUnderleafEditorOptions = {},
) {
  return {
    plugins: EditorKit,
    nodeId: {
      idCreator: () => crypto.randomUUID(),
      filterInline: true,
      filterText: true,
      initialValueIds: "if-needed" as const,
    },
    value: options.value ?? [{ type: "p", children: [{ text: "" }] }],
  }
}

export function useUnderleafEditor(options: CreateUnderleafEditorOptions = {}) {
  const editor = usePlateEditor(underleafEditorOptions(options))

  return editor
}

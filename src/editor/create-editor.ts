import type { Value } from "platejs"

import { NavigationFeedbackPlugin, usePlateEditor } from "platejs/react"

import { EditorKit } from "./editor-kit"

/**
 * Plate's navigation feedback (footnote and contents jumps flash their target)
 * adds an editor selector to every element, so each keystroke re-ran one per
 * element: about 10 ms at 800 blocks. Its transforms stay; only the
 * per-element highlight is off (footnotes keep their own, and block jumps
 * flash through `features/block-jump`).
 */
const QuietNavigationFeedback = NavigationFeedbackPlugin.extend({
  inject: { nodeProps: { query: () => false } },
})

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
    plugins: [...EditorKit, QuietNavigationFeedback],
    // Slate renders top-level blocks in chunks and re-renders only the chunk
    // that changed. Plate's default (1,000 blocks, one chunk below that) made
    // every key re-render every block's wrapper. No chunk wrapper element: the
    // page view needs the blocks as direct children of the editor, and sets
    // content-visibility on them itself.
    chunking: { chunkSize: 48, contentVisibilityAuto: false },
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

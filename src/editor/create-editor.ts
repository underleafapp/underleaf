import type { Value } from "platejs"
import { Scrubber } from "slate"

import { NavigationFeedbackPlugin, usePlateEditor } from "platejs/react"

import { EditorKit } from "./editor-kit"

/**
 * Slate puts the whole document, as JSON, in the message of every "no node at this path" error,
 * and Plate's `getIf` lookups catch such errors all the time. On a long document that stringify
 * was most of the cost of a big paste (14 s of 22 s at 1,500 paragraphs). Messages now name the
 * node without its contents.
 */
Scrubber.setScrubber((key, value) => {
  if (key === "" && value && typeof value === "object" && typeof (value as { apply?: unknown }).apply === "function") return "[editor]"
  return key === "children" && Array.isArray(value) ? `[${value.length} children]` : value
})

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

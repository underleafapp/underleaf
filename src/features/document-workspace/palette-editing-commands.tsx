import { useCallback, useMemo, type ComponentType } from "react"
import { NodeApi, type TElement } from "platejs"
import type { PlateEditor } from "platejs/react"
import { LinkIcon, MagnifyingGlassIcon, PlusIcon, TextTIcon } from "@underleaf/document-export/product-icons"

import { useRegisterCommands, useRegisterSearch, type Command } from "@/components/command-menu-context"
import { insertGroups } from "@/components/ui/insert-groups"
import { EDITOR_ACTIONS } from "@/editor/action-registry"
import type { CommandBus } from "@/features/commands/command-bus"
import { findMatches } from "@/features/find/find-matches"
import { currentZoomHook } from "@/features/page-view/zoom-control"
import { usePageViewMode } from "@/features/page-view/view-mode-store"

const MARKS = [
  [EDITOR_ACTIONS.bold, "bold"],
  [EDITOR_ACTIONS.italic, "italic"],
  [EDITOR_ACTIONS.underline, "underline"],
  [EDITOR_ACTIONS.strikethrough, "strikethrough"],
  [EDITOR_ACTIONS.inlineCode, "code"],
  [EDITOR_ACTIONS.highlight, "highlight"],
] as const

/** Other words people type for a block. */
const INSERT_WORDS: Record<string, string[]> = {
  toc: ["table of contents", "outline"], pagebreak: ["page break"], mermaid: ["mermaid", "flowchart"], equation: ["math", "latex", "formula"],
  bibliography: ["references", "sources"], img: ["picture", "photo", "figure"], hr: ["line", "rule", "separator"], barchart: ["bar", "line", "pie"],
  plot: ["function", "plot"], code_block: ["code block", "snippet"], ul: ["bullets", "unordered"], ol: ["ordered"], a: ["url", "hyperlink"], p: ["text", "body"],
}

/** Places in the document shown under the actions. */
const MAX_PLACES = 6
const BEFORE = 24
const AFTER = 90

/** The words around a match, for its row. */
function around(text: string, start: number, end: number): string {
  const from = Math.max(0, start - BEFORE)
  return `${from > 0 ? "…" : ""}${text.slice(from, end + AFTER).trim()}${text.length > end + AFTER ? "…" : ""}`
}

/**
 * The palette's editing commands (text styles, every block Insert has, find and zoom) and the places in the document
 * that hold what was typed. Loaded when the palette first opens.
 */
export default function PaletteEditingCommands({ editor, commandBus, editable }: { editor: PlateEditor; commandBus: CommandBus; editable: boolean }) {
  const format = useMemo<Command[]>(() => !editable ? [] : MARKS.map(([action, mark]) => ({
    ...action,
    keywords: [...action.keywords],
    icon: TextTIcon,
    searchOnly: true,
    onSelect: () => { editor.tf.toggleMark(mark); editor.tf.focus() },
  })), [editor, editable])

  const insert = useMemo<Command[]>(() => !editable ? [] : insertGroups.flatMap(({ group, items }) => items.map((item) => ({
    id: `insert.${item.value}`,
    label: `Insert ${/^[A-Z][a-z]/.test(item.label ?? "") ? `${item.label![0]!.toLowerCase()}${item.label!.slice(1)}` : item.label ?? item.value}`,
    description: group,
    keywords: ["add", ...(INSERT_WORDS[item.value] ?? [])],
    icon: PlusIcon as ComponentType<{ className?: string }>,
    searchOnly: true,
    onSelect: () => {
      if (!editor.selection) editor.tf.select(editor.api.end([]))
      item.onSelect(editor, item.value)
      if (item.focusEditor !== false) editor.tf.focus()
    },
  }))), [editor, editable])

  const mode = usePageViewMode((state) => state.mode)
  const view = useMemo<Command[]>(() => [
    { id: "editor.find", label: "Find", description: "Find words in this document", shortcut: "⌘F", keywords: ["search"], icon: MagnifyingGlassIcon, onSelect: () => { commandBus.execute("editor.find") } },
    ...(editable ? [{ id: "editor.find-replace", label: "Find and Replace", description: "Change words throughout this document", shortcut: "⌘⌥F", keywords: ["search", "substitute"], icon: MagnifyingGlassIcon, searchOnly: true, onSelect: () => { commandBus.execute("editor.find-replace") } }] : []),
    // The continuous view is always at full size.
    ...(mode === "continuous" ? [] : [
      { id: "view.zoom-in", label: "Zoom In", shortcut: "⌘+", keywords: ["bigger", "larger", "scale"], icon: MagnifyingGlassIcon, searchOnly: true, onSelect: () => currentZoomHook()?.step(1) },
      { id: "view.zoom-out", label: "Zoom Out", shortcut: "⌘−", keywords: ["smaller", "scale"], icon: MagnifyingGlassIcon, searchOnly: true, onSelect: () => currentZoomHook()?.step(-1) },
      { id: "view.zoom-fit", label: "Zoom to Fit", shortcut: "⌘0", keywords: ["actual size", "window", "reset"], icon: MagnifyingGlassIcon, searchOnly: true, onSelect: () => currentZoomHook()?.fit() },
    ]),
  ], [commandBus, editable, mode])

  const places = useCallback((query: string): Command[] => {
    const shown = new Set<string>()
    const found: Command[] = []
    for (const match of findMatches(editor.children, query, false)) {
      const key = match.path.join(".")
      if (shown.has(key)) continue
      shown.add(key)
      const node = NodeApi.get<TElement>(editor, match.path)
      if (!node) continue
      const text = NodeApi.string(node)
      found.push({
        id: `place.${key}`,
        label: match.field || !text ? query : around(text, match.start, match.end),
        icon: LinkIcon,
        onSelect: () => {
          const element = editor.api.toDOMNode(node)
          element?.scrollIntoView({ block: "center", behavior: "smooth" })
          const start = editor.api.start(match.path)
          if (start) editor.tf.select(start)
          editor.tf.focus()
        },
      })
      if (found.length === MAX_PLACES) break
    }
    return found
  }, [editor])

  useRegisterCommands("Format", format)
  useRegisterCommands("Insert", insert)
  useRegisterCommands("View", view)
  useRegisterSearch("In this document", places)
  return null
}

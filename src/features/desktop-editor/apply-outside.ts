import type { PlateEditor } from "platejs/react"
import type { Path, Point } from "platejs"
import { enableMetadataUndo, type MetadataUndoEntry } from "@/editor/document/apply-agent-snapshot"
import { quietly } from "@/editor/document/settings-undo"
import { useDocumentStore } from "@/editor/document/store"
import type { EditorDocument } from "@/lib/desktop-app"

type Block = { id?: unknown } & Record<string, unknown>
type Metadata = MetadataUndoEntry["before"]

/** What a change made outside the editor (an agent, the command line, another window) did, as the page saw it. */
export interface OutsideChange {
  before: readonly Block[]
  after: readonly Block[]
  metaBefore: Metadata
  metaAfter: Metadata
}

const listeners = new Set<(change: OutsideChange) => void>()

/** Hears every outside change the editor takes in; returns the function that stops listening. */
export function onOutsideChange(listener: (change: OutsideChange) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const idOf = (node: unknown): string | undefined => {
  const id = (node as Block | undefined)?.id
  return typeof id === "string" && id ? id : undefined
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

/** A point named by its top-level block's id, so it can be found again after blocks move. */
interface Anchor { id?: string; index: number; rest: Path; offset: number; text?: string }

function leafText(editor: PlateEditor, path: Path): string | undefined {
  const leaf = editor.api.node(path)
  const text = leaf ? (leaf[0] as { text?: unknown }).text : undefined
  return typeof text === "string" ? text : undefined
}

function anchorOf(editor: PlateEditor, point: Point): Anchor {
  const [index = 0, ...rest] = point.path
  return { id: idOf(editor.children[index]), index, rest, offset: point.offset, text: leafText(editor, point.path) }
}

/**
 * Where an offset in `before` lands in `after`: text the other program added or removed ahead of the
 * caret moves it along, so typing goes on where the person was (it kept the old number and jumped back).
 */
export function mapOffset(before: string, after: string, offset: number): number {
  if (before === after) return offset
  const most = Math.min(before.length, after.length)
  let prefix = 0
  while (prefix < most && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix += 1
  let suffix = 0
  while (suffix < most - prefix && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) suffix += 1
  if (offset <= prefix) return offset
  const fromEnd = before.length - offset
  if (fromEnd <= suffix) return after.length - fromEnd
  return Math.max(prefix, Math.min(after.length, after.length - fromEnd))
}

function pointFor(editor: PlateEditor, anchor: Anchor): Point | undefined {
  const index = anchor.id ? editor.children.findIndex((node) => idOf(node) === anchor.id) : anchor.index
  if (index < 0) {
    // The block went: the start of whatever now sits where it was.
    const at = Math.min(anchor.index, editor.children.length - 1)
    return at >= 0 ? editor.api.start([at]) ?? undefined : undefined
  }
  const path = [index, ...anchor.rest]
  const text = leafText(editor, path)
  if (text !== undefined) {
    const offset = anchor.text === undefined ? anchor.offset : mapOffset(anchor.text, text, anchor.offset)
    return { path, offset: Math.min(offset, text.length) }
  }
  return editor.api.end([index]) ?? undefined
}

/**
 * Takes in the file as an agent or another program left it, changing only the blocks that differ, so the
 * caret stays where the person is typing (replacing the whole value put it at the top of the document).
 * The change is one undo step, and an undo also puts back the title and settings it changed.
 */
export function applyOutsideDocument(editor: PlateEditor, document: EditorDocument): void {
  enableMetadataUndo(editor)
  const next = document.content as unknown as Block[]
  const before = [...editor.children] as Block[]
  const store = useDocumentStore.getState()
  const metaBefore: Metadata = { title: store.title, publishing: { ...store.publishing }, variables: [...store.variables] }
  const metaAfter: Metadata = { title: document.title, publishing: { ...document.publishing }, variables: [...document.variables] } as Metadata

  const selection = editor.selection
  const anchors = selection ? { anchor: anchorOf(editor, selection.anchor), focus: anchorOf(editor, selection.focus) } : undefined
  const contentChanged = before.length !== next.length || before.some((node, index) => node !== next[index] && !same(node, next[index]))

  if (contentChanged) {
    editor.tf.withNewBatch(() => {
      editor.tf.withoutNormalizing(() => {
        const wanted = new Set(next.map(idOf).filter((id): id is string => Boolean(id)))
        // Blocks that are gone, last first so the paths ahead stay right.
        for (let index = editor.children.length - 1; index >= 0; index -= 1) {
          const id = idOf(editor.children[index])
          if (id && !wanted.has(id)) editor.tf.removeNodes({ at: [index] })
        }
        next.forEach((node, index) => {
          const id = idOf(node)
          const current = editor.children[index] as Block | undefined
          if (current && id && idOf(current) === id) {
            if (!same(current, node)) {
              editor.tf.removeNodes({ at: [index] })
              editor.tf.insertNodes(node as never, { at: [index], select: false })
            }
            return
          }
          const from = id ? editor.children.findIndex((candidate, at) => at > index && idOf(candidate) === id) : -1
          if (from > index) {
            editor.tf.moveNodes({ at: [from], to: [index] })
            const moved = editor.children[index] as Block
            if (!same(moved, node)) {
              editor.tf.removeNodes({ at: [index] })
              editor.tf.insertNodes(node as never, { at: [index], select: false })
            }
            return
          }
          if (current && !id && !idOf(current)) {
            // Neither has an id: matched by place.
            if (!same(current, node)) {
              editor.tf.removeNodes({ at: [index] })
              editor.tf.insertNodes(node as never, { at: [index], select: false })
            }
            return
          }
          editor.tf.insertNodes(node as never, { at: [index], select: false })
        })
        while (editor.children.length > next.length) editor.tf.removeNodes({ at: [editor.children.length - 1] })
      })
    })
    const batch = editor.history?.undos?.[editor.history.undos.length - 1]
    if (batch && !same(metaBefore, metaAfter)) Object.assign(batch, { metadataUndo: { before: metaBefore, after: metaAfter } satisfies MetadataUndoEntry })
    if (anchors) {
      const anchor = pointFor(editor, anchors.anchor)
      const focus = pointFor(editor, anchors.focus)
      if (anchor && focus) editor.tf.select({ anchor, focus })
    }
  }
  quietly(() => useDocumentStore.setState({ title: document.title, publishing: document.publishing, variables: document.variables }))
  reportOutsideChange({ before, after: [...editor.children] as Block[], metaBefore, metaAfter })
}

/** Tells the listeners about one outside change. */
export function reportOutsideChange(change: OutsideChange): void {
  for (const listener of listeners) {
    try { listener(change) } catch { /* a listener's failure is its own */ }
  }
}


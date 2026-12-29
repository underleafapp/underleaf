import type { PlateEditor } from "platejs/react"
import type { Path, Point } from "platejs"
import type { MetadataUndoEntry } from "@/editor/document/apply-agent-snapshot"
import { isTransientEditorNode } from "@/editor/document/document-persistence-utils"
import { quietly } from "@/editor/document/settings-undo"
import { useDocumentStore } from "@/editor/document/store"
import type { EditorDocument } from "@/lib/desktop-app"
import { rebaseHistory } from "./rebase-history"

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

/**
 * A block as the file holds it: without the editor-only nodes an open slash or citation menu puts in the text
 * (`slash_input`, `reference_input`), and with the text pieces they split joined again.
 */
function persistedForm(value: unknown): unknown {
  if (Array.isArray(value)) {
    const out: unknown[] = []
    for (const child of value) {
      if (isTransientEditorNode(child)) continue
      const node = persistedForm(child)
      const last = out[out.length - 1]
      if (isText(node) && isText(last) && sameMarks(node, last)) out[out.length - 1] = { ...last, text: last.text + node.text }
      else out.push(node)
    }
    // Joining can leave an empty piece beside a full one, as Slate's normalizing would remove it.
    return out.length > 1 ? out.filter((node) => !(isText(node) && node.text === "")) : out
  }
  if (!value || typeof value !== "object") return value
  const record = value as Record<string, unknown>
  return Array.isArray(record.children) ? { ...record, children: persistedForm(record.children) } : value
}

type TextLeaf = { text: string } & Record<string, unknown>
const isText = (node: unknown): node is TextLeaf => typeof (node as TextLeaf | undefined)?.text === "string" && !("children" in (node as object))
function sameMarks(a: TextLeaf, b: TextLeaf): boolean {
  const { text: _a, ...marksA } = a
  const { text: _b, ...marksB } = b
  return JSON.stringify(marksA) === JSON.stringify(marksB)
}

/**
 * Whether the editor's block is the file's. An open slash menu is not a difference: replacing the block for it
 * closed the menu and sent the next keys to the old caret (the editor's own save, read back, did that).
 */
function makeComparer() {
  const raw = new WeakMap<object, string>()
  const persisted = new WeakMap<object, string>()
  const stringify = (value: unknown, cache: WeakMap<object, string>, transform?: (v: unknown) => unknown): string => {
    if (value && typeof value === "object") {
      const hit = cache.get(value)
      if (hit !== undefined) return hit
      const text = JSON.stringify(transform ? transform(value) : value)
      cache.set(value, text)
      return text
    }
    return JSON.stringify(transform ? transform(value) : value)
  }
  return (current: unknown, next: unknown): boolean => {
    if (current === next || stringify(current, raw) === stringify(next, raw)) return true
    return stringify(current, persisted, persistedForm) === stringify(next, persisted, persistedForm)
  }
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
 * The change is not an undo step: Ctrl+Z steps back through the person's own edits, which are moved past it
 * (`rebaseHistory`), and an agent's turn has its own Undo.
 */
export function applyOutsideDocument(editor: PlateEditor, document: EditorDocument): void {
  const next = document.content as unknown as Block[]
  const before = [...editor.children] as Block[]
  const store = useDocumentStore.getState()
  const metaBefore: Metadata = { title: store.title, publishing: { ...store.publishing }, variables: [...store.variables] }
  const metaAfter: Metadata = { title: document.title, publishing: { ...document.publishing }, variables: [...document.variables] } as Metadata

  const selection = editor.selection
  const anchors = selection ? { anchor: anchorOf(editor, selection.anchor), focus: anchorOf(editor, selection.focus) } : undefined
  const same = makeComparer()
  const contentChanged = before.length !== next.length || before.some((node, index) => node !== next[index] && !same(node, next[index]))

  if (contentChanged) {
    const start = editor.operations.length
    editor.tf.withoutSaving(() => {
      editor.tf.withoutNormalizing(() => {
        const replace = (index: number, node: Block) => {
          editor.tf.removeNodes({ at: [index] })
          editor.tf.insertNodes(node as never, { at: [index], select: false })
        }
        const wanted = new Set(next.map(idOf).filter((id): id is string => Boolean(id)))
        // Blocks that are gone, last first so the paths ahead stay right.
        for (let index = editor.children.length - 1; index >= 0; index -= 1) {
          const id = idOf(editor.children[index])
          if (id && !wanted.has(id)) editor.tf.removeNodes({ at: [index] })
        }
        // Track unplaced initial blocks with a Fenwick tree so lookups and updates stay O(log N).
        const initialCount = editor.children.length
        const origPos = new Map<string, number>()
        editor.children.forEach((child, at) => {
          const id = idOf(child)
          if (id && !origPos.has(id)) origPos.set(id, at)
        })
        const tree = new Int32Array(initialCount + 1)
        const alive = new Uint8Array(initialCount)
        alive.fill(1)
        const add = (pos: number, delta: number) => {
          for (let i = pos + 1; i <= initialCount; i += i & -i) tree[i] = tree[i]! + delta
        }
        const prefixBefore = (pos: number) => {
          let sum = 0
          for (let i = pos; i > 0; i -= i & -i) sum += tree[i]!
          return sum
        }
        for (let i = 0; i < initialCount; i += 1) add(i, 1)
        let cursor = 0
        const markPlaced = (pos: number) => {
          if (pos >= 0 && pos < initialCount && alive[pos]) {
            alive[pos] = 0
            add(pos, -1)
          }
        }
        const firstAlive = () => {
          while (cursor < initialCount && !alive[cursor]) cursor += 1
          return cursor < initialCount ? cursor : -1
        }
        next.forEach((node, index) => {
          const id = idOf(node)
          const current = editor.children[index] as Block | undefined
          if (current && id && idOf(current) === id) {
            if (!same(current, node)) {
              replace(index, node)
            }
            const pos = origPos.get(id)
            if (pos !== undefined && alive[pos]) markPlaced(pos)
            else markPlaced(firstAlive())
            return
          }
          const orig = id ? origPos.get(id) : undefined
          if (orig !== undefined && alive[orig]) {
            const from = index + prefixBefore(orig)
            if (from > index) {
              editor.tf.moveNodes({ at: [from], to: [index] })
              const moved = editor.children[index] as Block
              if (!same(moved, node)) {
                replace(index, node)
              }
              markPlaced(orig)
              return
            }
          }
          if (current && !id && !idOf(current)) {
            // Neither has an id: matched by place.
            if (!same(current, node)) {
              replace(index, node)
            }
            markPlaced(firstAlive())
            return
          }
          editor.tf.insertNodes(node as never, { at: [index], select: false })
        })
        while (editor.children.length > next.length) editor.tf.removeNodes({ at: [editor.children.length - 1] })
      })
    })
    rebaseHistory(editor.history as never, editor.operations.slice(start))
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


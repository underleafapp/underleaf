import type { ClipboardEvent } from 'react'
import type { PlateEditor } from 'platejs/react'
import { toast } from 'sonner'
import { captureEditorTarget } from './selection-target'

/**
 * The most HTML elements one paste may bring. Each becomes at least one node, and a document holds 100,000;
 * past this a paste would freeze the window for minutes and then could not be saved.
 */
export const MAX_PASTED_HTML_ELEMENTS = 30_000

/** How many elements the HTML opens, counting no further than `limit + 1`. */
export function countHtmlElements(html: string, limit = MAX_PASTED_HTML_ELEMENTS): number {
  const tag = /<[a-z][a-z0-9-]*[\s>/]/gi
  let count = 0
  while (tag.exec(html) && count <= limit) count++
  return count
}

export interface PasteRequest {
  editor: PlateEditor
  values: ReadonlyMap<string, string>
  selection: PlateEditor['selection']
  claimPlainText: boolean
}
type Insert = (at: PlateEditor['selection']) => void | Promise<void>
export type PasteAction = (draftId?: string) => Insert | Promise<Insert>
type Codec = typeof import('./markdown-paste')

export function insertClipboardData(editor: PlateEditor, values: ReadonlyMap<string, string>, at: PlateEditor['selection']) {
  const data = new DataTransfer()
  values.forEach((value, type) => data.setData(type, value))
  editor.tf.withoutNormalizing(() => {
    if (at) editor.tf.select(at)
    editor.tf.insertData(data)
  })
}

function snapshot(event: ClipboardEvent<HTMLDivElement>, editor: PlateEditor) {
  const clipboard = event.clipboardData
  const target = event.target as Element | null
  if (!clipboard || clipboard.files?.length || Array.from(clipboard.items ?? []).some(item => item.kind === 'file')) return
  if (editor.api?.isReadOnly?.() || target?.closest?.('input, textarea, select') || target?.closest?.('[contenteditable]')?.getAttribute('contenteditable') === 'false') return
  const types = Array.from(clipboard.types)
  if (types.some(type => /^(?:files|application\/x-(?:slate|plate)-fragment)$/i.test(type.split(';')[0].trim()))) return
  const values = new Map<string, string>()
  for (const type of new Set([...types, 'text/plain', 'text/html', 'text/markdown', 'text/rtf'])) {
    try {
      const value = clipboard.getData(type)?.replace(/\u0000/g, '')
      if (value) values.set(type.split(';')[0].trim().toLowerCase(), value)
    } catch { /* An unavailable flavor does not invalidate other formats. */ }
  }
  if (values.size && !/\bdata-(?:slate|plate)-fragment\s*=/i.test(values.get('text/html') ?? '')) return values
}

/** Lazy capture owns the event before clipboard data expires. With a loaded
 * codec, native formats can instead pass straight through to the browser. */
export async function captureMarkdownPaste(
  event: ClipboardEvent<HTMLDivElement>, editor: PlateEditor, draftId?: string,
  eager?: { codec: Codec; claimPlainText: boolean },
): Promise<boolean> {
  const values = snapshot(event, editor)
  if (!values) return false
  const claim = () => { event.preventDefault(); event.stopPropagation() }
  if (countHtmlElements(values.get('text/html') ?? '') > MAX_PASTED_HTML_ELEMENTS) {
    claim()
    toast.error('That is too much to paste at once', { description: 'Paste it in smaller parts, such as a few thousand table cells at a time.' })
    return true
  }
  const target = captureEditorTarget(editor)
  const stale = () => editor.api?.isReadOnly?.() || (target.hadSelection && !target.resolve())
  try {
    if (stale()) return false
    if (!eager) claim()
    const codec = eager?.codec ?? await import('./markdown-paste').catch(() => null)
    if (stale()) return true
    const request = { editor, values, selection: target.resolve(), claimPlainText: eager?.claimPlainText ?? true }
    let action: PasteAction | null = null
    try { action = codec?.planPaste(request) ?? null }
    catch { /* Plate can still insert the original clipboard. */ }
    if (!action || !codec) {
      if (eager) return false
      insertClipboardData(editor, values, request.selection)
      return true
    }
    if (eager) claim()
    let insert: Insert
    try { insert = await action(draftId) }
    catch { insert = at => codec.pasteFallback(request, at) }
    if (stale()) return true
    // A failed metadata update must never replay a fragment already inserted.
    const before = editor.children
    try { await insert(target.resolve()) }
    catch {
      if (editor.children === before && !stale()) codec.pasteFallback(request, target.resolve())
      else toast.error('Could not finish pasting. Check the inserted content.')
    }
    return true
  } finally { target.release() }
}

import type { ClipboardEvent } from 'react'
import type { PlateEditor } from 'platejs/react'
import { captureEditorTarget } from './selection-target'

/** Own the event before loading parsers; clipboard data may expire after dispatch. */
export async function captureMarkdownPaste(
  event: ClipboardEvent<HTMLDivElement>,
  editor: PlateEditor,
  draftId?: string,
): Promise<boolean> {
  const clipboard = event.clipboardData
  const target = event.target as Element | null
  if (!clipboard || clipboard.files?.length || Array.from(clipboard.items ?? []).some(item => item.kind === 'file') || Array.from(clipboard.types).some(type => /^(?:files|application\/x-(?:slate|plate)-fragment)$/i.test(type.split(';')[0].trim()))) return false
  if (editor.api.isReadOnly() || target?.closest?.('input, textarea, select') || target?.closest?.('[contenteditable]')?.getAttribute('contenteditable') === 'false') return false
  const types = Array.from(clipboard.types)
  const values = new Map<string, string>()
  for (const type of new Set([...types, 'text/plain', 'text/html', 'text/markdown'])) {
    try { values.set(type, clipboard.getData(type)) } catch { values.set(type, '') }
  }
  if (/\bdata-(?:slate|plate)-fragment\s*=/i.test(values.get('text/html') ?? '')) return false
  if (![...values.values()].some(Boolean)) return false
  const tracked = captureEditorTarget(editor)
  if (tracked.hadSelection && !tracked.resolve()) { tracked.release(); return false }
  const dataTransfer = { types, files: [], items: [], getData: (type: string) => values.get(type) ?? '' } as unknown as DataTransfer
  const capturedEvent = { target: event.target, clipboardData: dataTransfer, preventDefault() {}, stopPropagation() {} } as unknown as ClipboardEvent<HTMLDivElement>
  event.preventDefault()
  event.stopPropagation()
  const insertNative = () => {
    if (editor.api.isReadOnly()) return
    const range = tracked.resolve()
    if (tracked.hadSelection && !range) return
    editor.tf.withoutNormalizing(() => {
      if (range) editor.tf.select(range)
      editor.tf.insertData(dataTransfer)
    })
  }
  try {
    const { handleMarkdownPaste } = await import('./markdown-paste')
    if (editor.api.isReadOnly() || (tracked.hadSelection && !tracked.resolve())) return true
    const handled = await handleMarkdownPaste(capturedEvent, editor, draftId, { target: tracked, claimPlainText: true })
    if (!handled) insertNative()
  } catch {
    // Chunk/network failure must still preserve the clipboard through Plate's
    // standard HTML/plain-text insertion path.
    insertNative()
  } finally { tracked.release() }
  return true
}

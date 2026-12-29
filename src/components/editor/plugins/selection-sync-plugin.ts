import { useEffect } from 'react';
import { RangeApi } from 'platejs';
import { createPlatePlugin, useEditorRef, type PlateEditor } from 'platejs/react';

/**
 * Slate reads the page's selection a little after it changes (selectionchange is throttled), so a
 * key pressed right after Shift+Arrow or a click (Cmd+B, Cmd+C, another Shift+Arrow) used to act on
 * the selection from a moment before. Before each key or copy reaches the editor, take the
 * selection the person sees.
 */
export function syncSelection(editor: PlateEditor): void {
  const dom = window.getSelection();
  if (!dom || dom.rangeCount === 0) return;
  const root = editor.api.toDOMNode(editor);
  if (!root || !root.contains(dom.anchorNode) || !root.contains(dom.focusNode)) return;
  const range = editor.api.toSlateRange(dom, { exactMatch: false, suppressThrow: true });
  if (!range) return;
  if (editor.selection && RangeApi.equals(range, editor.selection)) return;
  editor.tf.select(range);
}

const MODIFIERS = new Set(['Meta', 'Control', 'Shift', 'Alt']);

export const SelectionSyncPlugin = createPlatePlugin({
  key: 'selectionSync',
  useHooks: () => {
    const editor = useEditorRef();
    useEffect(() => {
      // Capture phase on the document: runs before Plate's and Slate's own handlers.
      const onKey = (event: KeyboardEvent) => {
        if (event.isComposing || MODIFIERS.has(event.key)) return;
        syncSelection(editor);
      };
      const onClipboard = () => syncSelection(editor);
      // A sidebar render before Slate's throttled selectionchange can put the
      // previous caret back over the word the browser just selected.
      const onDoubleClick = (event: MouseEvent) => {
        if (event.target instanceof Element && event.target.closest('[data-slate-string]') && !window.getSelection()?.isCollapsed) {
          syncSelection(editor);
        }
      };
      document.addEventListener('dblclick', onDoubleClick, true);
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('copy', onClipboard, true);
      document.addEventListener('cut', onClipboard, true);
      return () => {
        document.removeEventListener('dblclick', onDoubleClick, true);
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('copy', onClipboard, true);
        document.removeEventListener('cut', onClipboard, true);
      };
    }, [editor]);
  },
});

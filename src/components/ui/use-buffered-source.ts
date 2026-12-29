import { useCallback, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { type PlateElement, useEditorRef, useReadOnly } from 'platejs/react';

/** Keep typing local until pause or blur. Undo and agent writes replace the
 * pending draft. Changing another property of the node must not flush it. */
export function useBufferedSource(element: ComponentProps<typeof PlateElement>['element'], source: string, delay: number) {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const [value, setValue] = useState(source);
  const draft = useRef(source);
  const saved = useRef(source);
  const current = useRef(element);
  const timer = useRef<number | undefined>(undefined);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (saved.current === draft.current) return;
    const at = editor.api.findPath(current.current);
    // Slate may still know a removed element's old path during unmount.
    // A replacement at that path must never receive the pending source.
    if (!at || editor.api.node(at)?.[0] !== current.current) return;
    editor.tf.setNodes({ source: draft.current }, { at });
    saved.current = draft.current;
  }, [editor]);

  useLayoutEffect(() => {
    current.current = element;
    if (source !== saved.current || readOnly) {
      window.clearTimeout(timer.current);
      draft.current = saved.current = source;
      setValue(source);
    }
  }, [element, source, readOnly]);
  useLayoutEffect(() => flush, [flush]);

  function update(next: string) {
    if (readOnly) return;
    draft.current = next;
    setValue(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, delay);
  }
  return { value, update, flush };
}

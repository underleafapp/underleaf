import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { type PlateElement, useEditorRef, useReadOnly } from 'platejs/react';
import { useAgentEditing } from '@/features/local-agent/use-agent-editing';

type Figure = ComponentProps<typeof PlateElement>['element'];
type Fields = Record<string, unknown>;

export function useFigureEditor(element: Figure) {
  const editorRef = useEditorRef();
  const readOnly = useReadOnly();
  const agentEditing = useAgentEditing(element, readOnly);
  const figureRef = useRef<HTMLElement>(null);
  const caption = typeof element.caption === 'string' ? element.caption : '';

  // Drawing text can finish after the figure moved, was removed or became read-only.
  const editable = useRef<Figure | null>(null);
  useLayoutEffect(() => {
    editable.current = readOnly ? null : element;
    return () => { editable.current = null; };
  }, [element, readOnly]);

  function setFields(change: Fields | ((live: Figure) => Fields)) {
    const current = editable.current;
    if (!current || readOnly || current.id !== element.id || current.type !== element.type) return;
    const at = editorRef.api.findPath(current);
    if (!at || editorRef.api.node(at)?.[0] !== current) return;
    const fields = typeof change === 'function' ? change(current) : change;
    // Clearing an optional plot bound restores automatic scaling.
    const unset = Object.keys(fields).filter((key) => fields[key] === undefined);
    if (!unset.length) return editorRef.tf.setNodes(fields, { at });
    const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    editorRef.tf.withoutNormalizing(() => {
      if (Object.keys(set).length) editorRef.tf.setNodes(set, { at });
      editorRef.tf.unsetNodes(unset, { at });
    });
  }

  const updateCaption = (caption: string) => setFields({ caption });
  return { readOnly, agentEditing, figureRef, caption, updateCaption, setFields };
}

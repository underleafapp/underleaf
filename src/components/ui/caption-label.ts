import { useEditorSelector, useElement } from 'platejs/react';

import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';

/** "Figure 2" or "Table 1", as print numbers this block before its caption; none while unnumbered. */
export function useCaptionLabel(): string | undefined {
  const element = useElement();
  const id = typeof element.id === 'string' ? element.id : undefined;
  const publishing = useDocumentStore((state) => state.publishing);
  return useEditorSelector(
    (editor) => {
      const target = id ? numberingFor(editor.children, publishing).byId.get(id) : undefined;
      return target && !target.provisional ? target.label : undefined;
    },
    [publishing, id],
  );
}

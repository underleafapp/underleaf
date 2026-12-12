import { useElement } from 'platejs/react';

import { useStructureSelector } from '@/editor/document/structure';
import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';

/** "Figure 2" or "Table 1", as print numbers this block before its caption; none while unnumbered. */
export function useCaptionLabel(): string | undefined {
  const element = useElement();
  const id = typeof element.id === 'string' ? element.id : undefined;
  const publishing = useDocumentStore((state) => state.publishing);
  return useStructureSelector(
    (children) => {
      const target = id ? numberingFor(children, publishing).byId.get(id) : undefined;
      return target && !target.provisional ? target.label : undefined;
    },
    [publishing, id],
  );
}

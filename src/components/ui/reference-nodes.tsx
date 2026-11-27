'use client';

import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorSelector } from 'platejs/react';
import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { cn } from '@/lib/utils';

type NodeRecord = Record<string, unknown>;

const chipClass = 'mx-px inline-block rounded-sm px-1 text-[0.92em] align-baseline';

/** Shows what a ref points at, with the number the PDF will show. */
export function RefElement(props: PlateElementProps) {
  const element = props.element as NodeRecord;
  const publishing = useDocumentStore((state) => state.publishing);
  // Select a string so the chip re-renders only when its own label changes.
  const label = useEditorSelector((editor) => numberingFor(editor.children, publishing).refLabel(element), [element, publishing]);
  const detail = useEditorSelector((editor) => {
    const target = typeof element.target === 'string' ? numberingFor(editor.children, publishing).byId.get(element.target) : undefined;
    return target?.detail.slice(0, 60) ?? '';
  }, [element, publishing]);
  const broken = label === '??';
  const target = typeof element.target === 'string' ? element.target : '';
  return (
    <PlateElement {...props} as="span" className="inline-block" attributes={{ ...props.attributes, contentEditable: false }}>
      <span
        contentEditable={false}
        data-reference-chip="ref"
        title={broken ? `No numbered node with ID ${target || '(none)'}` : `Reference${detail ? `: ${detail}` : ''}`}
        className={cn(chipClass, broken ? 'bg-destructive/10 text-destructive' : 'bg-sky-500/10 text-sky-700 dark:text-sky-300')}
      >
        {label}
      </span>
      {props.children}
    </PlateElement>
  );
}

export function CiteElement(props: PlateElementProps) {
  const element = props.element as NodeRecord;
  const publishing = useDocumentStore((state) => state.publishing);
  const label = useEditorSelector((editor) => numberingFor(editor.children, publishing).citeLabel(element), [element, publishing]);
  const keys = Array.isArray(element.keys) ? element.keys.filter((key): key is string => typeof key === 'string') : [];
  const broken = label === '[?]';
  return (
    <PlateElement {...props} as="span" className="inline-block" attributes={{ ...props.attributes, contentEditable: false }}>
      <span
        contentEditable={false}
        data-reference-chip="cite"
        title={broken ? `Not in the bibliography: ${keys.join(', ') || '(no keys)'}` : `Citation: ${keys.join(', ')}`}
        className={cn(chipClass, broken ? 'bg-destructive/10 text-destructive' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300')}
      >
        {label}
      </span>
      {props.children}
    </PlateElement>
  );
}

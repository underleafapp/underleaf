'use client';

import * as React from 'react';
import { useEditorSelector, useElement } from 'platejs/react';

import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { cn } from '@/lib/utils';

import { CaptionTextarea } from './caption';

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

/**
 * The caption of a chart, graph, diagram or drawing (a plain string on the
 * node) set as print sets it: a <figcaption> with "Figure 1:" before the text,
 * in the page's caption style. Like print it takes no room while empty; the
 * pointer over the figure shows where to write one.
 */
export function FigureCaption({ value, onValueChange, readOnly, name, placeholder = 'Add a caption' }: {
  value: string;
  onValueChange: (text: string) => void;
  readOnly: boolean;
  /** The field's accessible name ("Chart caption"). */
  name: string;
  placeholder?: string;
}) {
  const label = useCaptionLabel();
  const [editing, setEditing] = React.useState(false);
  const shown = value.trim() !== '' || label !== undefined || editing;
  if (!shown && readOnly) return null;
  return (
    <figcaption
      contentEditable={false}
      data-plate-prevent-deselect
      className={cn(!shown && 'absolute inset-x-0 top-full opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100')}
    >
      <CaptionTextarea
        value={value}
        onValueChange={onValueChange}
        readOnly={readOnly}
        label={label}
        className="mt-0 block"
        placeholder={placeholder}
        aria-label={name}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
      />
    </figcaption>
  );
}

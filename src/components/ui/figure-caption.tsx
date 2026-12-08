'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

import { CaptionTextarea } from './caption';
import { useCaptionLabel } from './caption-label';

export { useCaptionLabel } from './caption-label';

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
      className={cn(!shown && 'absolute inset-x-0 top-full z-10 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100')}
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

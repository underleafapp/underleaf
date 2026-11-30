'use client';

import * as React from 'react';
import { useElement } from 'platejs/react';

import { mediaCaptionText } from '@/components/ui/media-caption-text';

import { CaptionTextarea } from './caption';
import { useCaptionLabel } from './figure-caption';

/**
 * A table's caption where print sets it: a <caption> above the rows, "Table 1:"
 * and then the text, left aligned. Shown when print shows one (a caption, or a
 * number because the table is referenced), and kept while it is being edited.
 */
export function TableCaption({ readOnly }: { readOnly: boolean }) {
  const element = useElement();
  const label = useCaptionLabel();
  const [editing, setEditing] = React.useState(false);
  const text = mediaCaptionText(element.caption);
  if (!text && !label && !editing) return null;
  return (
    <caption contentEditable={false} data-plate-prevent-deselect>
      <CaptionTextarea
        readOnly={readOnly}
        label={label}
        align="left"
        className="mt-0 block"
        placeholder="Write a caption…"
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
      />
    </caption>
  );
}

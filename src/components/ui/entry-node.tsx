'use client';

import * as React from 'react';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorSelector, useReadOnly } from 'platejs/react';
import { entryKindOf } from '@underleaf/document-core/entry';
import { EntryPreview, problemNumberOf } from '@underleaf/document-export/entry-element-static';
import { createEditKit } from '@/components/ui/edit-in-place';
import { cn } from '@/lib/utils';

type NodeRecord = Record<string, unknown>;

/**
 * Record block ("entry"), edited where it prints: click the text and type.
 * Its layout, caption, switches and optional parts are in the Format tab of
 * the side panel: nothing floats over the page.
 */

export function EntryElement(props: PlateElementProps) {
  const { editor } = props;
  const element = props.element as NodeRecord;
  const readOnly = useReadOnly();
  const kind = entryKindOf(element);
  const id = typeof element.id === 'string' ? element.id : '';
  const problemNumber = useEditorSelector((current) => (kind === 'problem' ? problemNumberOf(current.children, id) : undefined), [id, kind]);
  // Optional parts show once they have text (switched on in the Format tab).
  const revealed = React.useMemo<ReadonlySet<string>>(() => new Set(), []);

  const at = () => editor.api.findPath(props.element);
  const write = (key: string, value: unknown) => {
    const path = at();
    if (!path) return;
    const empty = value === undefined || value === '' || value === false || (Array.isArray(value) && value.length === 0);
    if (empty) editor.tf.unsetNodes(key, { at: path });
    else editor.tf.setNodes({ [key]: value } as Partial<NodeRecord>, { at: path });
  };

  const kit = createEditKit({
    id,
    readOnly,
    revealed,
    read: () => {
      const path = at();
      return (path ? editor.api.node(path)?.[0] as NodeRecord | undefined : undefined) ?? element;
    },
    write,
  });

  return (
    <PlateElement
      {...props}
      className={cn('group/entry relative', kind === 'cover' ? 'my-0' : 'my-3', props.className)}
      attributes={{ ...props.attributes, contentEditable: false, 'data-entry-kind': kind } as typeof props.attributes}
    >
      <div contentEditable={false}>
        <EntryPreview entry={element} problemNumber={problemNumber} edit={kit} />
      </div>
      {props.children}
    </PlateElement>
  );
}

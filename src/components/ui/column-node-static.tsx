import type { TColumnElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { COLUMN_GAP, columnFlexStyle } from '@underleaf/document-export/column-layout';
import { SlateElement } from 'platejs/static';

/** A column of a side-by-side block, laid out as print lays it out (`column-layout.ts`). */
export function ColumnElementStatic(props: SlateElementProps<TColumnElement>) {
  return (
    <SlateElement {...props} style={columnFlexStyle(props.element.width)}>
      {props.children}
    </SlateElement>
  );
}

export function ColumnGroupElementStatic(props: SlateElementProps) {
  return (
    <SlateElement {...props}>
      <div style={{ display: 'flex', width: '100%', gap: COLUMN_GAP }}>{props.children}</div>
    </SlateElement>
  );
}

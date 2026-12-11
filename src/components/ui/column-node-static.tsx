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

/**
 * DOCX-compatible column component using table cell.
 */
export function ColumnElementDocx(props: SlateElementProps<TColumnElement>) {
  const { width } = props.element;

  return (
    <SlateElement
      {...props}
      as="td"
      style={{
        width: width ?? 'auto',
        verticalAlign: 'top',
        padding: '4px 8px',
        border: 'none',
      }}
    >
      {props.children}
    </SlateElement>
  );
}

/**
 * DOCX-compatible column group component using table layout.
 */
export function ColumnGroupElementDocx(props: SlateElementProps) {
  return (
    <SlateElement {...props}>
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          border: 'none',
          tableLayout: 'fixed',
        }}
      >
        <tbody>
          <tr>{props.children}</tr>
        </tbody>
      </table>
    </SlateElement>
  );
}

'use client';

import * as React from 'react';

import type { TColumnElement, TElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { setColumns } from '@platejs/layout';
import {
  COLUMN_GAP,
  COLUMN_LAYOUTS,
  type ColumnLayout,
  columnFlexStyle,
  columnShare,
  matchColumnLayout,
} from '@underleaf/document-export/column-layout';
import {
  PlateElement,
  useEditorRef,
  useElement,
  useReadOnly,
  useRemoveNodeButton,
  useSelected,
} from 'platejs/react';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';
import { Columns3Icon, RowsIcon, Trash2Icon } from '@/components/ui/icons';
import { unwrapColumnGroup } from '@/components/editor/column-transforms';
import { cn } from '@/lib/utils';

/**
 * One column of a side-by-side block. Its stored width is a share of the row after the gaps
 * (`column-layout.ts`), exactly as print lays it out, so the editor draws no frame or padding of
 * its own: a faint outline shows the columns only while the pointer is over the row.
 */
export function ColumnElement(props: PlateElementProps<TColumnElement>) {
  return (
    <PlateElement {...props} style={columnFlexStyle(props.element.width)}>
      {props.children}
    </PlateElement>
  );
}

/**
 * A side-by-side block. Its one control, the layout button, sits in the page margin to the right
 * of the row (where it covers no text) and shows while the caret is in the row or the pointer is
 * over it.
 */
export function ColumnGroupElement(props: PlateElementProps) {
  const readOnly = useReadOnly();
  const selected = useSelected();
  const [menuOpen, setMenuOpen] = React.useState(false);

  return (
    <PlateElement {...props} className="group/columns relative">
      <div className="flex" style={{ gap: COLUMN_GAP }}>
        {props.children}
      </div>
      {!readOnly && (
        <div
          contentEditable={false}
          data-underleaf-ui
          className={cn(
            'absolute top-0 -right-10 select-none print:hidden',
            'transition-opacity',
            selected || menuOpen
              ? 'opacity-100'
              : 'opacity-0 group-hover/columns:opacity-100'
          )}
        >
          <ColumnLayoutMenu open={menuOpen} onOpenChange={setMenuOpen} />
        </div>
      )}
    </PlateElement>
  );
}

function ColumnLayoutMenu({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const editor = useEditorRef();
  const element = useElement<TElement>();
  const { props: removeProps } = useRemoveNodeButton({ element });
  const widths = element.children.map(
    (column) => (column as TColumnElement).width
  );
  const current = matchColumnLayout(widths);

  const apply = (layout: ColumnLayout) => {
    const at = editor.api.findPath(element);
    if (!at) return;
    setColumns(editor, { at, widths: [...layout.widths] });
  };

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        aria-label="Column layout"
        title="Column layout"
        className="flex size-7 items-center justify-center rounded-full text-ink-faint hover:bg-fill-hover hover:text-foreground data-[popup-open]:bg-fill-pressed data-[popup-open]:text-foreground"
        onMouseDown={(event) => event.preventDefault()}
      >
        <Columns3Icon className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right" className="min-w-48">
        {COLUMN_LAYOUTS.map((layout) => (
          <DropdownMenuCheckboxItem
            key={layout.label}
            checked={current === layout}
            // A layout is a choice, not a toggle: the menu closes on it.
            closeOnClick
            onClick={() => apply(layout)}
          >
            <LayoutPreview widths={layout.widths} />
            {layout.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            const at = editor.api.findPath(element);
            if (at) unwrapColumnGroup(editor, at);
          }}
        >
          <RowsIcon className="size-4" />
          Stack as normal text
        </DropdownMenuItem>
        <DropdownMenuItem onClick={removeProps.onClick}>
          <Trash2Icon className="size-4" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A thumbnail of the layout: one bar per column, sized by its share. */
function LayoutPreview({ widths }: { widths: readonly string[] }) {
  return (
    <span aria-hidden className="flex h-3 w-5 shrink-0 gap-0.5">
      {widths.map((width, i) => (
        <span
          key={i}
          className="rounded-[2px] bg-current opacity-40"
          style={{ flex: `${columnShare(width)} 1 0%` }}
        />
      ))}
    </span>
  );
}

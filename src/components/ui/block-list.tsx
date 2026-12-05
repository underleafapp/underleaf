'use client';

import React from 'react';

import { NodeApi, type TListElement } from 'platejs';

import { isOrderedList } from '@platejs/list';
import {
  useTodoListElement,
  useTodoListElementState,
} from '@platejs/list/react';
import {
  type PlateElementProps,
  type RenderNodeWrapper,
  useReadOnly,
} from 'platejs/react';

import { cn } from '@/lib/utils';

const config: Record<
  string,
  {
    Li: React.FC<PlateElementProps & { lineBreakBadge?: React.ReactNode }>;
    Marker: React.FC<PlateElementProps>;
  }
> = {
  todo: {
    Li: TodoLi,
    Marker: TodoMarker,
  },
};

export const BlockList: RenderNodeWrapper = (props) => {
  if (!props.element.listStyleType) return;
  if (!isOrderedList(props.element) && props.element.listStyleType !== 'todo') return;

  return (props) => <List {...props} />;
};

function List(props: PlateElementProps & { lineBreakBadge?: React.ReactNode }) {
  const { listStart, listStyleType } = props.element as TListElement;
  const { Li, Marker } = config[listStyleType] ?? {};
  const List = isOrderedList(props.element) ? 'ol' : 'ul';

  return (
    <List
      className="relative m-0 p-0"
      style={{ listStyleType: listStyleType === 'todo' ? 'none' : listStyleType }}
      start={listStart}
    >
      {Marker && <Marker {...props} />}
      {Li ? (
        <Li {...props} />
      ) : (
        <li>
          {props.children}
          {props.lineBreakBadge}
        </li>
      )}
    </List>
  );
}

/** Print draws the box as a glyph in the line ("☐ Task"), so the editor's box sits there too, as text. */
function TodoMarker() {
  return null;
}

function TodoLi(
  props: PlateElementProps & { lineBreakBadge?: React.ReactNode }
) {
  const state = useTodoListElementState({ element: props.element });
  const { checkboxProps } = useTodoListElement(state);
  const readOnly = useReadOnly();
  const checked = checkboxProps.checked === true;

  return (
    <li className="list-none">
      <span
        contentEditable={false}
        role="checkbox"
        aria-checked={checked}
        aria-label={NodeApi.string(props.element).trim() || 'Task'}
        tabIndex={readOnly ? -1 : 0}
        className={cn('select-none', !readOnly && 'cursor-pointer')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => { if (!readOnly) checkboxProps.onCheckedChange?.(!checked); }}
        onKeyDown={(event) => {
          if (readOnly || (event.key !== ' ' && event.key !== 'Enter')) return;
          event.preventDefault();
          checkboxProps.onCheckedChange?.(!checked);
        }}
      >
        {checked ? '☑ ' : '☐ '}
      </span>
      {props.children}
      {props.lineBreakBadge}
    </li>
  );
}

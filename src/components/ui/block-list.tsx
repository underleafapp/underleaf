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

export const BlockList: RenderNodeWrapper = (props) => {
  if (!props.element.listStyleType) return;
  if (!isOrderedList(props.element) && props.element.listStyleType !== 'todo') return;

  return (props) => <List {...props} />;
};

function List(props: PlateElementProps) {
  const { listStart, listStyleType } = props.element as TListElement;
  const List = isOrderedList(props.element) ? 'ol' : 'ul';

  return (
    <List
      className="relative m-0 p-0"
      style={{ listStyleType: listStyleType === 'todo' ? 'none' : listStyleType }}
      start={listStart}
    >
      {listStyleType === 'todo' ? <TodoLi {...props} /> : <li>{props.children}</li>}
    </List>
  );
}

/** Print draws the box as a glyph in the line ("☐ Task"), so the editor's box sits there too, as text. */
function TodoLi(props: PlateElementProps) {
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
    </li>
  );
}

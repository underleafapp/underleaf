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

/** The box is a glyph ("☐"), as text, so print draws the same one; it hangs in the marker column. */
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
        // Hung where a bullet or number sits, so the text lines up with the other lists'.
        className={cn('-ml-[1.5em] inline-block w-[1.5em] select-none', !readOnly && 'cursor-pointer')}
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

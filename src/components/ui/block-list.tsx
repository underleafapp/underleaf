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

/** Draw the marker in document ink at the text size, independent of glyph fallback. */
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
        <span aria-hidden className="inline-block size-[1em] rounded-[0.15em] border-[0.12em] border-current align-[-0.12em]"
          style={{ color: 'var(--ul-ink)', background: checked ? 'currentColor' : undefined }}>
          {checked && <span className="block h-[75%] w-[42%] translate-x-[70%] rotate-45 border-r-[0.14em] border-b-[0.14em]"
            style={{ borderColor: 'var(--ul-bg, white)' }} />}
        </span>
      </span>
      {props.children}
    </li>
  );
}

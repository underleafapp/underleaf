import type { RenderStaticNodeWrapper, TListElement } from 'platejs';
import type { SlateRenderElementProps } from 'platejs/static';
import { isOrderedList } from '@platejs/list';

export const BlockListStatic: RenderStaticNodeWrapper = (props) => {
  if (!props.element.listStyleType) return;
  return (props) => <List {...props} />;
};

function List(props: SlateRenderElementProps) {
  const { indent, listStart, listRestart, listStyleType, checked } = props.element as TListElement;
  const level = typeof indent === 'number' && indent > 0 ? indent : 0;
  const marginLeft = level > 0 ? `${level * 24}px` : undefined;
  if (listStyleType === 'todo') return <ul style={{ listStyle: 'none', margin: 0, padding: 0, marginLeft }}>
    <li className="ul-todo-item" data-list-style-type="todo" data-checked={checked ? 'true' : 'false'} style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
      <span className="ul-todo-check" data-underleaf-ui style={{ flex: 'none', width: 16, ...(level > 0 ? { marginLeft: -24 } : {}) }} role="img" aria-label={checked ? 'Completed task' : 'Incomplete task'}>{checked ? '☑' : '☐'}</span>
      <div className={checked ? 'ul-todo-done' : undefined} style={checked ? { textDecoration: 'line-through', color: '#737373' } : undefined}>{props.children}</div>
    </li>
  </ul>;
  const List = isOrderedList(props.element) ? 'ol' : 'ul';
  return <List style={{ listStyleType, margin: 0, padding: 0, marginLeft }} start={listRestart ?? listStart}><li>{props.children}</li></List>;
}

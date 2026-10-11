import type { SlateElementProps } from 'platejs/static';
import { SlateElement } from 'platejs/static';

export function PageBreakElementStatic(props: SlateElementProps) {
  return <SlateElement {...props} aria-hidden="true" style={{ breakBefore: 'page', pageBreakBefore: 'always' }}>{props.children}</SlateElement>;
}

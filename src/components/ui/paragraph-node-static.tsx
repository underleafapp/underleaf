
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';

import { cn } from '@/lib/utils';
import { listClass } from './paragraph-node';

export function ParagraphElementStatic(props: SlateElementProps) {
  return (
    <SlateElement {...props} className={cn('m-0 px-0 py-1', listClass(props.element))} style={{ ...props.style, lineHeight: typeof props.element.lineHeight === 'number' ? props.element.lineHeight : undefined }}>
      {props.children}
    </SlateElement>
  );
}

'use client';

import type { PlateElementProps } from 'platejs/react';
import { PlateElement } from 'platejs/react';
import { cn } from '@/lib/utils';

/**
 * Every list item, bulleted or numbered, carries `ul-list-item`, so the page CSS can tell list items
 * from paragraphs by one class. A `:has(> ol)` or a `[class*=…]` beside a sibling combinator there made
 * the browser restyle the whole document whenever a block was added or removed (each Enter and Backspace).
 */
export function listClass(element: object): string | undefined {
  const type = (element as { listStyleType?: unknown }).listStyleType;
  return typeof type === 'string' && type ? `ul-list-item slate-listStyleType-${type}` : undefined;
}

export function ParagraphElement(props: PlateElementProps) {
  return (
    <PlateElement
      {...props}
      className={cn('m-0 px-0 py-1 text-[15px] sm:text-base leading-relaxed text-foreground', listClass(props.element))}
    >
      {props.children}
    </PlateElement>
  );
}

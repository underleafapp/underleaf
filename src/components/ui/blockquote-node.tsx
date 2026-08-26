'use client';

import { type PlateElementProps, PlateElement } from 'platejs/react';

export function BlockquoteElement(props: PlateElementProps) {
  return (
    <PlateElement
      as="blockquote"
      className="my-3 border-l-2 border-primary/60 pl-4 py-0.5 italic text-muted-foreground/90 font-display text-[17px] leading-relaxed"
      {...props}
    />
  );
}

'use client';

import { type PlateElementProps, PlateElement } from 'platejs/react';

export function BlockquoteElement(props: PlateElementProps) {
  return (
    <PlateElement
      as="blockquote"
      className="my-2 border-l-2 border-foreground/20 pl-4 py-0.5 text-foreground/80"
      {...props}
    />
  );
}

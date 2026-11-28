'use client';


import type { PlateElementProps } from 'platejs/react';

import {
  PlateElement,
  useFocused,
  useReadOnly,
  useSelected,
} from 'platejs/react';

import { cn } from '@/lib/utils';
import { dividerStyle } from './divider-style';

export function HrElement(props: PlateElementProps) {
  const readOnly = useReadOnly();
  const selected = useSelected();
  const focused = useFocused();

  return (
    <PlateElement {...props}>
      <div className="py-4" contentEditable={false}>
        <hr
          // The print color is a light slate; on screen the rule follows the theme.
          style={{ ...dividerStyle(props.element), borderTopColor: 'var(--border)' }}
          className={cn(
            'border-none',
            selected && focused && 'ring-2 ring-ring ring-offset-2',
            !readOnly && 'cursor-pointer'
          )}
        />
      </div>
      {props.children}
    </PlateElement>
  );
}

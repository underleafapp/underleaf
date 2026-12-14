'use client';


import * as React from 'react';

import { DndPlugin } from '@platejs/dnd';
import { useBlockSelected } from '@platejs/selection/react';
import { cva } from 'class-variance-authority';
import { type PlateElementProps, usePluginOption } from 'platejs/react';

export const blockSelectionVariants = cva(
  'pointer-events-none absolute inset-0 z-1 bg-brand/[.13] transition-opacity',
  {
    defaultVariants: {
      active: true,
    },
    variants: {
      active: {
        false: 'opacity-0',
        true: 'opacity-100',
      },
    },
  }
);

/**
 * Tints the block while it is selected as a block (Select All, a drag across blocks). The tint is the
 * wrapper's `::after` (index.css, `data-block-selected`), not an element of its own: putting a child
 * into hundreds of blocks at once made Chromium restyle and lay out the whole document (~10× slower).
 */
export function BlockSelection(props: PlateElementProps & { wrapperRef: React.RefObject<HTMLElement | null> }) {
  const isBlockSelected = useBlockSelected();
  const isDragging = usePluginOption(DndPlugin, 'isDragging');
  const { wrapperRef } = props;
  const state =
    !isBlockSelected || props.plugin.key === 'tr' || props.plugin.key === 'table'
      ? null
      : isDragging
        ? 'dragging'
        : 'selected';

  React.useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    if (state) wrapper.setAttribute('data-block-selected', state);
    else wrapper.removeAttribute('data-block-selected');
  }, [state, wrapperRef]);

  return null;
}

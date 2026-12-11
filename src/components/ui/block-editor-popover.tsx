'use client';

import * as React from 'react';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent } from './popover';

/**
 * The one way a block's own data is edited when it cannot be edited in place
 * on the page (a graph's functions, a diagram's source, a chart's numbers, a
 * resume entry's fields): a card that floats beside the block, anchored to
 * it, so the page never moves while it is open. Escape or a click outside
 * closes it.
 *
 * The card is portaled outside the editor. Keys and clipboard events typed in
 * it are kept from the editor, and clicks in it do not clear the block's
 * selection.
 */

/** Hover group the corner button follows: put it on the block's figure. */
export const BLOCK_EDIT_GROUP = 'group/block-edit';

const stop = (event: React.SyntheticEvent) => event.stopPropagation();
/** Escape still reaches the popover's own dismiss listener on the document. */
const keepKey = (event: React.KeyboardEvent) => { if (event.key !== 'Escape') event.stopPropagation(); };

export interface BlockEditorPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the card (and its corner button) is called, e.g. "Edit functions". */
  label: string;
  /** The corner button's icon. Without one the block opens the card itself (a click, a button of its own). */
  icon?: React.ReactNode;
  /** The block the card is placed against; the corner button when omitted. */
  anchor?: React.RefObject<HTMLElement | null>;
  className?: string;
  children: React.ReactNode;
}

export function BlockEditorPopover({ open, onOpenChange, label, icon, anchor, className, children }: BlockEditorPopoverProps) {
  return (
    <Popover
      open={open}
      modal={false}
      onOpenChange={(next, details) => {
        // A click on the block it belongs to keeps the card open (the block's own buttons and text open or switch it).
        const target = details.event?.target;
        if (!next && details.reason === 'outside-press' && target instanceof Node && anchor?.current?.contains(target)) return;
        onOpenChange(next);
      }}
    >
      {icon ? (
        <PopoverPrimitive.Trigger
          aria-label={label}
          title={label}
          data-underleaf-ui
          data-plate-prevent-deselect
          data-plate-prevent-unselect
          render={<button type="button" />}
          className={cn(
            'absolute right-1 top-1 z-10 inline-flex size-7 items-center justify-center rounded-full bg-background/85 text-muted-foreground shadow-xs backdrop-blur-sm transition-opacity duration-150 hover:bg-fill-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 [&_svg]:size-4',
            open ? 'bg-fill-selected text-foreground' : 'opacity-0 focus-visible:opacity-100 group-hover/block-edit:opacity-100 max-md:opacity-100 pointer-coarse:opacity-100',
          )}
        >
          {icon}
        </PopoverPrimitive.Trigger>
      ) : null}
      <PopoverContent
        anchor={anchor}
        side="bottom"
        align="end"
        sideOffset={8}
        collisionPadding={12}
        aria-label={label}
        data-underleaf-ui
        data-plate-prevent-deselect
        data-plate-prevent-unselect
        className={cn('max-h-[min(var(--available-height,70vh),36rem)] w-[min(26rem,calc(100vw-1.5rem))] overflow-auto p-3 text-xs', className)}
        onKeyDown={keepKey}
        onKeyUp={keepKey}
        onBeforeInput={stop}
        onPaste={stop}
        onCopy={stop}
        onCut={stop}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { KEYS } from 'platejs';
import { useEditorReadOnly } from 'platejs/react';

import { DockMoreToolbarButton } from '@/components/ui/dock-more-toolbar-button';
import { InlineEquationToolbarButton } from '@/components/ui/equation-toolbar-button';
import { BoldIcon, ItalicIcon } from '@/components/ui/icons';
import { InsertToolbarButton } from '@/components/ui/insert-toolbar-button';
import { LinkToolbarButton } from '@/components/ui/link-toolbar-button';
import { BulletedListToolbarButton, NumberedListToolbarButton } from '@/components/ui/list-toolbar-button';
import { MarkToolbarButton } from '@/components/ui/mark-toolbar-button';
import { Toolbar } from '@/components/ui/toolbar';
import { TextStyleToolbarButton, useTextContext } from '@/components/ui/text-style-toolbar-button';
import type { PagePlacement } from '@/components/document-editor-canvas';
import { cn } from '@/lib/utils';

/**
 * The always-visible editing toolbar, docked near the bottom of the editor
 * area. Render it inside `<Plate>` in a positioned parent. Hidden when the
 * editor is read-only and in print. The selection toolbar stays separate.
 */
/** Desk kept clear on each side of the pill (the container's `px-3`). */
const DOCK_EDGE_PX = 12;

/**
 * How far to slide the pill from the desk's center: under the page's center,
 * then back left just enough to clear `rightReservePx` (the zoom buttons), and
 * never past the desk's left edge.
 */
export function dockShift(centerPx: number, deskWidthPx: number, rightReservePx: number, pillWidthPx: number): number {
  if (pillWidthPx <= 0) return 0;
  const maxLeft = deskWidthPx - rightReservePx - pillWidthPx;
  const left = Math.max(DOCK_EDGE_PX, Math.min(centerPx - pillWidthPx / 2, maxLeft));
  return Math.round(left - (deskWidthPx - pillWidthPx) / 2);
}

export function EditorDock({ className, style, placement }: {
  className?: string;
  /** Insets that keep the dock beside the side panel. */
  style?: CSSProperties;
  /** Where the page sits, so the pill centers under it rather than under the desk. */
  placement?: PagePlacement;
}) {
  const readOnly = useEditorReadOnly();
  const pillRef = useRef<HTMLDivElement>(null);
  const [pillWidth, setPillWidth] = useState(0);
  useLayoutEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    const measure = () => setPillWidth(pill.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pill);
    return () => observer.disconnect();
  }, [readOnly]);
  const context = useTextContext();
  if (readOnly) return null;
  const shift = placement ? dockShift(placement.centerPx, placement.deskWidthPx, placement.rightReservePx, pillWidth) : 0;

  return (
    <div
      data-slot="editor-dock"
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-4 z-40 flex justify-center px-3 print:hidden',
        className,
      )}
      style={style}
    >
      <Toolbar
        ref={pillRef}
        style={shift ? { transform: `translateX(${shift}px)` } : undefined}
        aria-label="Editing toolbar"
        // Keep the editor selection when pressing the pill's padding or separators.
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) event.preventDefault();
        }}
        // On a phone the groups wrap onto a second row rather than scrolling out of reach.
        data-underleaf-ui
        // Drawn as the platform draws a floating toolbar (`native-toolbar`, src/index.css), like the selection toolbar.
        className="native-toolbar pointer-events-auto max-w-full justify-center [&_.flex-wrap]:flex-nowrap"
      >
        {/* Text tools appear only where they apply and slide in or out as the caret moves. */}
        <Reveal show={context.canSwitchStyle}>
          <TextStyleToolbarButton />
          <DockSeparator />
        </Reveal>
        <Reveal show={context.inText}>
          <MarkToolbarButton nodeType={KEYS.bold} tooltip="Bold (Mod+B)">
            <BoldIcon />
          </MarkToolbarButton>
          <MarkToolbarButton nodeType={KEYS.italic} tooltip="Italic (Mod+I)">
            <ItalicIcon />
          </MarkToolbarButton>
          <LinkToolbarButton />
          <InlineEquationToolbarButton />
          <DockSeparator />
          <BulletedListToolbarButton />
          <NumberedListToolbarButton />
          <DockSeparator />
        </Reveal>
        <div className="flex items-center">
          <InsertToolbarButton />
          <DockMoreToolbarButton inText={context.inText} />
        </div>
      </Toolbar>
    </div>
  );
}

/**
 * Toolbar controls that come and go with the selection. The width eases
 * between zero and its content (a grid track from 0fr to 1fr), so the pill
 * resizes smoothly instead of jumping. Hidden controls are inert.
 */
function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!show}
      inert={!show}
      className={cn(
        'grid transition-[grid-template-columns,opacity] duration-200 ease-out motion-reduce:transition-none',
        show ? 'grid-cols-[1fr] opacity-100' : 'grid-cols-[0fr] opacity-0',
      )}
    >
      <div className="flex min-w-0 items-center overflow-hidden">{children}</div>
    </div>
  );
}

function DockSeparator() {
  return <div aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />;
}

'use client';

import { KEYS } from 'platejs';
import { useEditorReadOnly } from 'platejs/react';

import { AlignToolbarButton } from '@/components/ui/align-toolbar-button';
import { InlineEquationToolbarButton } from '@/components/ui/equation-toolbar-button';
import { RedoToolbarButton, UndoToolbarButton } from '@/components/ui/history-toolbar-button';
import { BoldIcon, ItalicIcon, UnderlineIcon } from '@/components/ui/icons';
import { InsertToolbarButton } from '@/components/ui/insert-toolbar-button';
import { LinkToolbarButton } from '@/components/ui/link-toolbar-button';
import { BulletedListToolbarButton, NumberedListToolbarButton } from '@/components/ui/list-toolbar-button';
import { MarkToolbarButton } from '@/components/ui/mark-toolbar-button';
import { MoreToolbarButton } from '@/components/ui/more-toolbar-button';
import { Toolbar, ToolbarGroup } from '@/components/ui/toolbar';
import { TurnIntoToolbarButton } from '@/components/ui/turn-into-toolbar-button';
import type { PagePlacement } from '@/components/document-editor-canvas';
import { cn } from '@/lib/utils';

/**
 * The always-visible editing toolbar, docked near the bottom of the editor
 * area. Render it inside `<Plate>` in a positioned parent. Hidden when the
 * editor is read-only and in print. The selection toolbar stays separate.
 */
/** Room the pill needs on one row; with less, it centers on the whole desk instead of the page. */
const DOCK_ROW_PX = 680;

/** The dock's box: symmetric around the page's center, or the whole desk when that is too narrow. */
export function dockInsets(centerPx: number, deskWidthPx: number): { left: number; right: number } | undefined {
  const half = Math.min(centerPx, deskWidthPx - centerPx);
  if (half * 2 < DOCK_ROW_PX) return undefined;
  return { left: Math.max(0, centerPx - half), right: Math.max(0, deskWidthPx - centerPx - half) };
}

export function EditorDock({ className, placement }: {
  className?: string;
  /** Where the page sits, so the pill centers under it rather than under the desk. */
  placement?: PagePlacement;
}) {
  const readOnly = useEditorReadOnly();
  if (readOnly) return null;
  const insets = placement ? dockInsets(placement.centerPx, placement.deskWidthPx) : undefined;

  return (
    <div
      data-slot="editor-dock"
      style={insets}
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-4 z-40 flex justify-center px-3 print:hidden',
        className,
      )}
    >
      <Toolbar
        aria-label="Editing toolbar"
        // Keep the editor selection when pressing the pill's padding or separators.
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) event.preventDefault();
        }}
        // On a phone the groups wrap onto a second row rather than scrolling out of reach.
        className="pointer-events-auto max-w-full justify-center rounded-xl bg-popover/95 px-1.5 py-1 text-popover-foreground shadow-[0_0_0_0.5px_var(--line-strong),var(--elevation-lg)] backdrop-blur [&_.flex-wrap]:flex-nowrap"
      >
        <ToolbarGroup>
          <UndoToolbarButton />
          <RedoToolbarButton />
        </ToolbarGroup>
        <ToolbarGroup>
          <TurnIntoToolbarButton />
        </ToolbarGroup>
        <ToolbarGroup>
          <MarkToolbarButton nodeType={KEYS.bold} tooltip="Bold (Mod+B)">
            <BoldIcon />
          </MarkToolbarButton>
          <MarkToolbarButton nodeType={KEYS.italic} tooltip="Italic (Mod+I)">
            <ItalicIcon />
          </MarkToolbarButton>
          <MarkToolbarButton nodeType={KEYS.underline} tooltip="Underline (Mod+U)">
            <UnderlineIcon />
          </MarkToolbarButton>
          <LinkToolbarButton />
          <InlineEquationToolbarButton />
        </ToolbarGroup>
        <ToolbarGroup>
          <BulletedListToolbarButton />
          <NumberedListToolbarButton />
          <AlignToolbarButton />
        </ToolbarGroup>
        <ToolbarGroup>
          <InsertToolbarButton />
          <MoreToolbarButton includeExtended />
        </ToolbarGroup>
      </Toolbar>
    </div>
  );
}

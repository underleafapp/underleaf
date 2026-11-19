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
import { cn } from '@/lib/utils';

/**
 * The always-visible editing toolbar, docked near the bottom of the editor
 * area. Render it inside `<Plate>` in a positioned parent. Hidden when the
 * editor is read-only and in print. The selection toolbar stays separate.
 */
export function EditorDock({ className, leftInsetPx = 0 }: { className?: string; /** Desk covered on the left (the outline), so the pill centers under the page. */ leftInsetPx?: number }) {
  const readOnly = useEditorReadOnly();
  if (readOnly) return null;

  return (
    <div
      data-slot="editor-dock"
      style={leftInsetPx ? { left: leftInsetPx } : undefined}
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
        className="pointer-events-auto max-w-full flex-nowrap overflow-x-auto rounded-full border border-border/80 bg-popover/95 px-1.5 py-1 text-popover-foreground shadow-lg backdrop-blur scrollbar-none touch-pan-x [&_.flex-wrap]:flex-nowrap"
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

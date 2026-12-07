'use client';

import * as React from 'react';

import {
  BoldIcon,
  Code2Icon,
  HighlighterIcon,
  ItalicIcon,
  StrikethroughIcon,
  UnderlineIcon,
} from '@/components/ui/icons';
import { KEYS } from 'platejs';
import { useEditorReadOnly } from 'platejs/react';

import { EDITOR_SHORTCUTS } from '@/editor/action-registry';
import { modDisplay } from '@/lib/platform';

import { CommentToolbarButton } from '@/features/comments/comment-toolbar-button';
import { AiToolbarButton } from './ai-toolbar-button';
import { AlignToolbarButton } from './align-toolbar-button';
import { InlineEquationToolbarButton } from './equation-toolbar-button';
import { FontColorToolbarButton } from './font-color-toolbar-button';
import { FontSizeToolbarButton } from './font-size-toolbar-button';
import { IndentToolbarButton, OutdentToolbarButton } from './indent-toolbar-button';
import { LineHeightToolbarButton } from './line-height-toolbar-button';
import { LinkToolbarButton } from './link-toolbar-button';
import { MarkToolbarButton } from './mark-toolbar-button';
import { MoreToolbarButton } from './more-toolbar-button';
import { TableToolbarButton } from './table-toolbar-button';
import { ToolbarButton, ToolbarGroup } from './toolbar';
import { TurnIntoToolbarButton } from './turn-into-toolbar-button';
import { FillColorIcon, MoreOptionsIcon } from './semantic-icons';

/**
 * The selection toolbar. It opens as one short row with the formatting people
 * reach for while writing (block type, bold, italic, underline, link, math);
 * "More" expands it in place to every other control, so nothing is lost, and
 * it closes again with the selection. Undo, redo and inserting blocks live on
 * the keyboard, the hover "+" and the "/" menu instead.
 */
export function EditorToolbarButtons() {
  const readOnly = useEditorReadOnly();
  const [expanded, setExpanded] = React.useState(false);

  if (readOnly) return null;

  return (
    <div className="flex flex-col gap-1" data-expanded={expanded || undefined}>
      <div className="flex flex-nowrap items-center [&_.flex-wrap]:flex-nowrap">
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
          <AiToolbarButton />
          <CommentToolbarButton />
          <ToolbarButton
            pressed={expanded}
            tooltip={expanded ? 'Fewer options' : 'More formatting'}
            aria-label={expanded ? 'Fewer options' : 'More formatting'}
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            <MoreOptionsIcon />
          </ToolbarButton>
        </ToolbarGroup>
      </div>

      {expanded && (
        <div className="flex flex-wrap items-center border-t border-border/70 pt-1" data-toolbar-more="">
          <ToolbarGroup>
            <MarkToolbarButton
              nodeType={KEYS.strikethrough}
              tooltip={`Strikethrough (${modDisplay(EDITOR_SHORTCUTS.strikethrough.label)})`}
            >
              <StrikethroughIcon />
            </MarkToolbarButton>
            <MarkToolbarButton nodeType={KEYS.code} tooltip="Code (Mod+E)">
              <Code2Icon />
            </MarkToolbarButton>
            <MarkToolbarButton nodeType={KEYS.highlight} tooltip="Highlight">
              <HighlighterIcon />
            </MarkToolbarButton>
            <MoreToolbarButton />
          </ToolbarGroup>

          <ToolbarGroup>
            <FontColorToolbarButton nodeType="color" tooltip="Text color">
              <FillColorIcon />
            </FontColorToolbarButton>
            <FontColorToolbarButton nodeType="backgroundColor" tooltip="Text background">
              <FillColorIcon />
            </FontColorToolbarButton>
            <FontSizeToolbarButton />
          </ToolbarGroup>

          <ToolbarGroup>
            <AlignToolbarButton />
            <IndentToolbarButton />
            <OutdentToolbarButton />
            <LineHeightToolbarButton />
          </ToolbarGroup>

          <ToolbarGroup>
            <TableToolbarButton />
          </ToolbarGroup>
        </div>
      )}
    </div>
  );
}

'use client';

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

import { AiToolbarButton } from './ai-toolbar-button';
import { hasCloudFeatures } from '@/lib/product-mode';
import { AlignToolbarButton } from './align-toolbar-button';
import { InlineEquationToolbarButton } from './equation-toolbar-button';
import { FontColorToolbarButton } from './font-color-toolbar-button';
import { FontSizeToolbarButton } from './font-size-toolbar-button';
import { IndentToolbarButton, OutdentToolbarButton } from './indent-toolbar-button';
import { InsertToolbarButton } from './insert-toolbar-button';
import { LineHeightToolbarButton } from './line-height-toolbar-button';
import { LinkToolbarButton } from './link-toolbar-button';
import { BulletedListToolbarButton, NumberedListToolbarButton, TodoListToolbarButton } from './list-toolbar-button';
import { MarkToolbarButton } from './mark-toolbar-button';
import { MoreToolbarButton } from './more-toolbar-button';
import { RedoToolbarButton, UndoToolbarButton } from './history-toolbar-button';
import { TableToolbarButton } from './table-toolbar-button';
import { ToggleToolbarButton } from './toggle-toolbar-button';
import { ToolbarGroup } from './toolbar';
import { TurnIntoToolbarButton } from './turn-into-toolbar-button';
import { FillColorIcon } from './semantic-icons';

/**
 * The complete editing toolbar shared by the persistent and selection
 * surfaces. Keeping one button inventory prevents the floating toolbar from
 * silently becoming the only place where a formatting control is available.
 */
export function EditorToolbarButtons() {
  const readOnly = useEditorReadOnly();

  if (readOnly) return null;

  return (
    <>
      <ToolbarGroup>
        <UndoToolbarButton />
        <RedoToolbarButton />
        <InsertToolbarButton />
        {hasCloudFeatures() && <AiToolbarButton />}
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
        <MarkToolbarButton
          nodeType={KEYS.strikethrough}
          tooltip={`Strikethrough (${EDITOR_SHORTCUTS.strikethrough.label})`}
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
        <BulletedListToolbarButton />
        <NumberedListToolbarButton />
        <TodoListToolbarButton />
        <ToggleToolbarButton />
        <IndentToolbarButton />
        <OutdentToolbarButton />
        <AlignToolbarButton />
      </ToolbarGroup>

      <ToolbarGroup>
        <FontSizeToolbarButton />
        <FontColorToolbarButton nodeType="color" tooltip="Text color">
          <FillColorIcon />
        </FontColorToolbarButton>
        <FontColorToolbarButton nodeType="backgroundColor" tooltip="Text background">
          <FillColorIcon />
        </FontColorToolbarButton>
        <LineHeightToolbarButton />
      </ToolbarGroup>

      <ToolbarGroup>
        <TableToolbarButton />
        <InlineEquationToolbarButton />
        <LinkToolbarButton />
      </ToolbarGroup>
    </>
  );
}

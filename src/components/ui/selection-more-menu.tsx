'use client';

import * as React from 'react';

import { LineHeightPlugin } from '@platejs/basic-styles/react';
import { KEYS } from 'platejs';
import { useEditorRef, useEditorSelector } from 'platejs/react';
import { ChatCircleTextIcon } from '@underleaf/document-export/product-icons';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSelectionProp } from '@/components/ui/selection-prop';
import { EDITOR_SHORTCUTS } from '@/editor/action-registry';
import { desktopApp } from '@/lib/desktop-app';
import { modDisplay } from '@/lib/platform';

import { FontSizeRow } from './font-size-row';
import {
  ClearFormattingIcon,
  InlineCodeIcon,
  KeyboardShortcutIcon,
  LineHeightIcon,
  MoreOptionsIcon,
  StrikethroughIcon,
  SubscriptIcon,
  SuperscriptIcon,
} from './semantic-icons';
import { ToolbarButton } from './toolbar';

const MARKS = [
  { mark: KEYS.strikethrough, label: 'Strikethrough', Icon: StrikethroughIcon, keys: modDisplay(EDITOR_SHORTCUTS.strikethrough.label) },
  { mark: KEYS.code, label: 'Code', Icon: InlineCodeIcon, keys: modDisplay('Cmd+E') },
  { mark: KEYS.sup, label: 'Superscript', Icon: SuperscriptIcon, remove: KEYS.sub },
  { mark: KEYS.sub, label: 'Subscript', Icon: SubscriptIcon, remove: KEYS.sup },
  { mark: KEYS.kbd, label: 'Keyboard input', Icon: KeyboardShortcutIcon },
] as const;

/** What the selection toolbar's one row has no room for, by name: rarer marks, text size, line height and comments. */
export function SelectionMoreMenu() {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);
  const active = useEditorSelector((editor) => MARKS.filter(({ mark }) => editor.api.hasMark(mark)).map(({ mark }) => mark).join(), []);
  const lineHeights = editor.getInjectProps(LineHeightPlugin);
  const lineHeight = useSelectionProp({ defaultValue: lineHeights.defaultNodeValue, getProp: (node) => node.lineHeight });

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton pressed={open} tooltip="More options" aria-label="More options">
          <MoreOptionsIcon />
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="ignore-click-outside/toolbar min-w-60"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.tf.focus();
        }}
      >
        {MARKS.map(({ mark, label, Icon, ...rest }) => (
          <DropdownMenuCheckboxItem
            key={mark}
            checked={active.split(',').includes(mark)}
            closeOnClick
            onSelect={() => editor.tf.toggleMark(mark, 'remove' in rest ? { remove: rest.remove } : undefined)}
          >
            <Icon />
            {label}
            {'keys' in rest && <DropdownMenuShortcut>{rest.keys}</DropdownMenuShortcut>}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <FontSizeRow />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><LineHeightIcon />Line height</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="ignore-click-outside/toolbar">
            <DropdownMenuRadioGroup
              value={lineHeight}
              onValueChange={(next) => editor.getTransforms(LineHeightPlugin).lineHeight.setNodes(Number(next))}
            >
              {(lineHeights.validNodeValues ?? []).map((value) => (
                <DropdownMenuRadioItem key={value} value={value} closeOnClick>{value}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        {desktopApp()?.editor?.review && (
          <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event('underleaf-comment'))}>
            <ChatCircleTextIcon />
            Comment
            <DropdownMenuShortcut>{modDisplay('Cmd+Alt+M')}</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => editor.tf.removeMarks()}>
          <ClearFormattingIcon />
          Clear formatting
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

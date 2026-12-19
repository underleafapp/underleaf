'use client';

import * as React from 'react';


import { KEYS } from 'platejs';
import { useEditorRef } from 'platejs/react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';

import { ToolbarButton } from './toolbar';
import {
  ClearFormattingIcon,
  HighlightIcon,
  InlineCodeIcon,
  KeyboardShortcutIcon,
  MoreOptionsIcon,
  StrikethroughIcon,
  SubscriptIcon,
  SuperscriptIcon,
  UnderlineIcon,
} from './semantic-icons';

export function MoreToolbarButton({
  includeExtended = false,
  ...props
}: React.ComponentProps<typeof DropdownMenu> & { includeExtended?: boolean }) {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false} {...props}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton pressed={open} tooltip="More formatting options">
          <MoreOptionsIcon />
        </ToolbarButton>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        className="ignore-click-outside/toolbar flex max-h-[500px] min-w-[180px] flex-col overflow-y-auto"
        align="start"
      >
        <DropdownMenuGroup>
          {includeExtended && (
            <>
              <DropdownMenuItem onSelect={() => editor.tf.toggleMark(KEYS.underline)}>
                <UnderlineIcon />
                Underline
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editor.tf.toggleMark(KEYS.strikethrough)}>
                <StrikethroughIcon />
                Strikethrough
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editor.tf.toggleMark(KEYS.code)}>
                <InlineCodeIcon />
                Inline code
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editor.tf.toggleMark(KEYS.highlight)}>
                <HighlightIcon />
                Highlight
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            onSelect={() => {
              editor.tf.toggleMark(KEYS.kbd);
              editor.tf.collapse({ edge: 'end' });
              editor.tf.focus();
            }}
          >
            <KeyboardShortcutIcon />
            Keyboard input
          </DropdownMenuItem>

          <DropdownMenuItem
            onSelect={() => {
              editor.tf.toggleMark(KEYS.sup, {
                remove: KEYS.sub,
              });
              editor.tf.focus();
            }}
          >
            <SuperscriptIcon />
            Superscript
            {/* (⌘+,) */}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              editor.tf.toggleMark(KEYS.sub, {
                remove: KEYS.sup,
              });
              editor.tf.focus();
            }}
          >
            <SubscriptIcon />
            Subscript
            {/* (⌘+.) */}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              editor.tf.removeMarks();
              editor.tf.focus();
            }}
          >
            <ClearFormattingIcon />
            Clear formatting
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

'use client';

import * as React from 'react';

import type { DropdownMenuProps } from '@radix-ui/react-dropdown-menu';

import {
  KeyboardIcon,
  MoreHorizontalIcon,
  Code2Icon,
  HighlighterIcon,
  SubscriptIcon,
  StrikethroughIcon,
  SuperscriptIcon,
  UnderlineIcon,
} from 'lucide-react';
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

export function MoreToolbarButton({
  includeExtended = false,
  ...props
}: DropdownMenuProps & { includeExtended?: boolean }) {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false} {...props}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton pressed={open} tooltip="More formatting options">
          <MoreHorizontalIcon />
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
                <Code2Icon />
                Inline code
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editor.tf.toggleMark(KEYS.highlight)}>
                <HighlighterIcon />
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
            <KeyboardIcon />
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
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

'use client';

import * as React from 'react';

import type { TElement } from 'platejs';
import { KEYS } from 'platejs';
import { useEditorRef, useEditorSelector } from 'platejs/react';
import { useSelectionProp } from '@/components/ui/selection-prop';

import { getBlockType, setBlockType } from '@/components/editor/transforms';
import {
  CheckIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  PilcrowIcon,
  QuoteIcon,
} from '@/components/ui/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';

import { ToolbarButton, ToolbarMenuGroup } from './toolbar';

/** The kinds of text a paragraph can be switched between. Lists have their own buttons; code, callouts and columns are inserted. */
export const TEXT_STYLES = [
  { value: KEYS.p, label: 'Text', icon: <PilcrowIcon /> },
  { value: 'h1', label: 'Heading 1', icon: <Heading1Icon /> },
  { value: 'h2', label: 'Heading 2', icon: <Heading2Icon /> },
  { value: 'h3', label: 'Heading 3', icon: <Heading3Icon /> },
  { value: KEYS.blockquote, label: 'Quote', icon: <QuoteIcon /> },
] as const;

/** What the toolbar shows for a block type the menu does not list (older documents, lists). */
const OTHER_LABELS: Record<string, string> = {
  h4: 'Heading 4', h5: 'Heading 5', h6: 'Heading 6',
  [KEYS.ul]: 'Bulleted list', [KEYS.ol]: 'Numbered list', [KEYS.listTodo]: 'To-do list',
};

const TEXT_BLOCKS = new Set<string>([KEYS.p, 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', KEYS.blockquote]);

export interface TextContext {
  /** The caret or selection is in text that takes marks and lists (also inside tables and callouts). */
  inText: boolean;
  /** That text is a top-level paragraph, heading or quote, so its kind can be switched. */
  canSwitchStyle: boolean;
}

/**
 * Where the selection is, for a toolbar that only offers what applies: text
 * formatting in text, nothing of it in a code block, image, chart or
 * equation. With no text selection (blocks picked by their handles), text
 * tools stay, as they act on whole blocks.
 */
export function useTextContext(): TextContext {
  return useEditorSelector((editor) => {
    if (!editor.selection) return { inText: true, canSwitchStyle: true };
    const lowest = editor.api.block();
    const highest = editor.api.block({ highest: true });
    if (!lowest || !highest) return { inText: true, canSwitchStyle: true };
    const inText = TEXT_BLOCKS.has((lowest[0] as TElement).type);
    const top = (highest[0] as TElement).type;
    return { inText, canSwitchStyle: inText && (lowest[1].length === 1 || top === KEYS.blockquote) };
  }, [], { equalityFn: (a, b) => a.inText === b.inText && a.canSwitchStyle === b.canSwitchStyle });
}

/** Switch the paragraph at the caret between body text, a heading level and a quote. */
export function TextStyleToolbarButton(props: React.ComponentProps<typeof DropdownMenu>) {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);
  const value = useSelectionProp({
    defaultValue: KEYS.p,
    getProp: (node) => getBlockType(node as TElement),
  }) ?? KEYS.p;
  const label = TEXT_STYLES.find((item) => item.value === value)?.label ?? OTHER_LABELS[value] ?? 'Text';

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false} {...props}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton className="min-w-[92px] justify-between gap-1" pressed={open} tooltip="Text style" isDropdown>
          {label}
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="ignore-click-outside/toolbar min-w-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.tf.focus();
        }}
        align="start"
      >
        <ToolbarMenuGroup value={value} onValueChange={(type) => setBlockType(editor, type)} label="Text style">
          {TEXT_STYLES.map((item) => (
            <DropdownMenuRadioItem key={item.value} className="min-w-[168px] pl-2 *:first:[span]:hidden" value={item.value}>
              <span className="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center">
                <DropdownMenuItemIndicator>
                  <CheckIcon />
                </DropdownMenuItemIndicator>
              </span>
              {item.icon}
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </ToolbarMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

'use client';

import * as React from 'react';
import { canUndoRedo } from '@/editor/undo-availability';

import type { Alignment } from '@platejs/basic-styles';
import { TextAlignPlugin } from '@platejs/basic-styles/react';
import { useIndentButton, useOutdentButton } from '@platejs/indent/react';
import { KEYS } from 'platejs';
import { useEditorPlugin, useEditorRef, useEditorSelector } from 'platejs/react';
import { useSelectionProp } from '@/components/ui/selection-prop';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';

import { CheckIcon } from './icons';
import {
  AlignTextCenterIcon,
  AlignTextJustifyIcon,
  AlignTextLeftIcon,
  AlignTextRightIcon,
  ClearFormattingIcon,
  DecreaseIndentIcon,
  HighlightIcon,
  IncreaseIndentIcon,
  InlineCodeIcon,
  MoreOptionsIcon,
  RedoIcon,
  StrikethroughIcon,
  SubscriptIcon,
  SuperscriptIcon,
  UnderlineIcon,
  UndoIcon,
} from './semantic-icons';
import { ToolbarButton } from './toolbar';
import { hasNativeMenus, shortcutAccelerator, showNativeMenu, type NativeMenuEntry } from '@/lib/native-ui';

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

const MARKS = [
  { type: KEYS.underline, label: 'Underline', icon: <UnderlineIcon />, shortcut: `${MOD}U` },
  { type: KEYS.strikethrough, label: 'Strikethrough', icon: <StrikethroughIcon /> },
  { type: KEYS.code, label: 'Inline code', icon: <InlineCodeIcon />, shortcut: `${MOD}E` },
  { type: KEYS.highlight, label: 'Highlight', icon: <HighlightIcon /> },
  { type: KEYS.sup, label: 'Superscript', icon: <SuperscriptIcon />, remove: KEYS.sub },
  { type: KEYS.sub, label: 'Subscript', icon: <SubscriptIcon />, remove: KEYS.sup },
] as const;

const ALIGNMENTS = [
  { value: 'left', label: 'Align left', icon: <AlignTextLeftIcon /> },
  { value: 'center', label: 'Center', icon: <AlignTextCenterIcon /> },
  { value: 'right', label: 'Align right', icon: <AlignTextRightIcon /> },
  { value: 'justify', label: 'Justify', icon: <AlignTextJustifyIcon /> },
] as const;

/**
 * Everything the dock keeps out of sight: the rarer marks, alignment,
 * indent and clear formatting while the caret is in text, and undo and redo
 * (also Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z) always.
 */
export function DockMoreToolbarButton({ inText }: { inText: boolean }) {
  return hasNativeMenus() ? <NativeDockMoreButton inText={inText} /> : <PageDockMoreButton inText={inText} />;
}

/** The same menu as a system menu, in the app. */
function NativeDockMoreButton({ inText }: { inText: boolean }) {
  const { editor, tf } = useEditorPlugin(TextAlignPlugin);
  const raw = useSelectionProp({ defaultValue: 'left', getProp: (node) => node.align }) ?? 'left';
  const align = raw === 'start' ? 'left' : raw === 'end' ? 'right' : raw;
  const indent = useIndentButton().props;
  const outdent = useOutdentButton().props;
  const act = (run: () => void) => () => { run(); editor.tf.focus(); };

  const entries = (): NativeMenuEntry[] => {
    const list: NativeMenuEntry[] = [];
    if (inText) {
      list.push(
        ...MARKS.map((mark) => ({
          label: mark.label,
          accelerator: 'shortcut' in mark ? shortcutAccelerator(mark.shortcut) : undefined,
          run: act(() => editor.tf.toggleMark(mark.type, 'remove' in mark ? { remove: mark.remove } : undefined)),
        })),
        { separator: true },
        {
          label: 'Alignment',
          items: ALIGNMENTS.map((item) => ({
            label: item.label,
            checked: item.value === align,
            run: act(() => tf.textAlign.setNodes(item.value as Alignment)),
          })),
        },
        { label: 'Indent', run: () => indent.onClick?.() },
        { label: 'Outdent', run: () => outdent.onClick?.() },
        { label: 'Clear formatting', run: act(() => editor.tf.removeMarks()) },
        { separator: true },
      );
    }
    list.push(
      { label: 'Undo', disabled: !canUndoRedo(editor, 'undo'), accelerator: shortcutAccelerator(`${MOD}Z`), run: act(() => editor.undo()) },
      { label: 'Redo', disabled: !canUndoRedo(editor, 'redo'), accelerator: shortcutAccelerator(MOD === '⌘' ? '⇧⌘Z' : 'Ctrl+Y'), run: act(() => editor.redo()) },
    );
    return list;
  };

  return (
    <ToolbarButton
      tooltip="More"
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => { void showNativeMenu(entries(), event.currentTarget); }}
    >
      <MoreOptionsIcon />
    </ToolbarButton>
  );
}

function PageDockMoreButton({ inText }: { inText: boolean }) {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);
  // Read when the menu renders (it re-renders on open): a cover or style change moves the stacks without an editor change.
  const canUndo = useEditorSelector((current) => canUndoRedo(current, 'undo'), [open]);
  const canRedo = useEditorSelector((current) => canUndoRedo(current, 'redo'), [open]);
  const act = (run: () => void) => () => { run(); editor.tf.focus(); };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton pressed={open} tooltip="More">
          <MoreOptionsIcon />
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="ignore-click-outside/toolbar flex max-h-[520px] min-w-[200px] flex-col overflow-y-auto"
        align="end"
        onCloseAutoFocus={(event) => { event.preventDefault(); editor.tf.focus(); }}
      >
        {inText && (
          <>
            <DropdownMenuGroup>
              {MARKS.map((mark) => (
                <DropdownMenuItem
                  key={mark.type}
                  onSelect={act(() => editor.tf.toggleMark(mark.type, 'remove' in mark ? { remove: mark.remove } : undefined))}
                >
                  {mark.icon}
                  {mark.label}
                  {'shortcut' in mark && <DropdownMenuShortcut>{mark.shortcut}</DropdownMenuShortcut>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <AlignmentSubmenu />
              <IndentItem direction="in" />
              <IndentItem direction="out" />
              <DropdownMenuItem onSelect={act(() => editor.tf.removeMarks())}>
                <ClearFormattingIcon />
                Clear formatting
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuGroup>
          <DropdownMenuItem disabled={!canUndo} onSelect={act(() => editor.undo())}>
            <UndoIcon />
            Undo
            <DropdownMenuShortcut>{MOD}Z</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canRedo} onSelect={act(() => editor.redo())}>
            <RedoIcon />
            Redo
            <DropdownMenuShortcut>{MOD === '⌘' ? '⇧⌘Z' : 'Ctrl+Y'}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AlignmentSubmenu() {
  const { editor, tf } = useEditorPlugin(TextAlignPlugin);
  const raw = useSelectionProp({ defaultValue: 'left', getProp: (node) => node.align }) ?? 'left';
  const value = raw === 'start' ? 'left' : raw === 'end' ? 'right' : raw;
  const current = ALIGNMENTS.find((item) => item.value === value) ?? ALIGNMENTS[0];
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="gap-2">
        {current.icon}
        <span>Alignment</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="ignore-click-outside/toolbar min-w-[160px]">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(align) => {
            tf.textAlign.setNodes(align as Alignment);
            editor.tf.focus();
          }}
        >
          {ALIGNMENTS.map((item) => (
            <DropdownMenuRadioItem key={item.value} value={item.value} className="pl-2 *:first:[span]:hidden">
              <span className="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center">
                <DropdownMenuItemIndicator>
                  <CheckIcon />
                </DropdownMenuItemIndicator>
              </span>
              {item.icon}
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function IndentItem({ direction }: { direction: 'in' | 'out' }) {
  const indent = useIndentButton();
  const outdent = useOutdentButton();
  const { props } = direction === 'in' ? indent : outdent;
  return (
    <DropdownMenuItem onSelect={() => props.onClick?.()}>
      {direction === 'in' ? <IncreaseIndentIcon /> : <DecreaseIndentIcon />}
      {direction === 'in' ? 'Indent' : 'Outdent'}
    </DropdownMenuItem>
  );
}

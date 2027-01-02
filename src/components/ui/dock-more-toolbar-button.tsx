import * as React from 'react';
import { canUndoRedo } from '@/editor/undo-availability';

import type { Alignment } from '@platejs/basic-styles';
import { LineHeightPlugin, TextAlignPlugin } from '@platejs/basic-styles/react';
import { useIndentButton, useOutdentButton } from '@platejs/indent/react';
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
} from '@/components/ui/dropdown-menu';

import { CheckIcon } from './icons';
import {
  AlignTextCenterIcon,
  AlignTextJustifyIcon,
  AlignTextLeftIcon,
  AlignTextRightIcon,
  DecreaseIndentIcon,
  IncreaseIndentIcon,
  LineHeightIcon,
  MoreOptionsIcon,
  RedoIcon,
  UndoIcon,
} from './semantic-icons';
import { ToolbarButton } from './toolbar';
import { hasNativeMenus, shortcutAccelerator, showNativeMenu, type NativeMenuEntry } from '@/lib/native-ui';
import { isMac } from '@/lib/platform';

const MOD = isMac() ? '⌘' : 'Ctrl+';

const ALIGNMENTS = [
  { value: 'left', label: 'Align left', icon: <AlignTextLeftIcon /> },
  { value: 'center', label: 'Center', icon: <AlignTextCenterIcon /> },
  { value: 'right', label: 'Align right', icon: <AlignTextRightIcon /> },
  { value: 'justify', label: 'Justify', icon: <AlignTextJustifyIcon /> },
] as const;

/**
 * Everything the dock keeps out of sight: alignment and indent while the
 * caret is in text, and undo and redo (also Cmd/Ctrl+Z and
 * Shift+Cmd/Ctrl+Z) always. Marks are the selection toolbar's.
 */
export function DockMoreToolbarButton({ inText }: { inText: boolean }) {
  return hasNativeMenus() ? <NativeDockMoreButton inText={inText} /> : <PageDockMoreButton inText={inText} />;
}

/** The caret's alignment, with the logical `start` and `end` read as left and right. */
function useAlignValue() {
  const raw = useSelectionProp({ defaultValue: 'left', getProp: (node) => node.align }) ?? 'left';
  return raw === 'start' ? 'left' : raw === 'end' ? 'right' : raw;
}

function useLineHeight() {
  const editor = useEditorRef();
  const props = editor.getInjectProps(LineHeightPlugin);
  const value = useSelectionProp({ defaultValue: props.defaultNodeValue, getProp: node => node.lineHeight });
  const set = (next: string) => editor.getTransforms(LineHeightPlugin).lineHeight.setNodes(Number(next));
  return { value, set, options: (props.validNodeValues ?? []).map(String) };
}

/** The same menu as a system menu, in the app. */
function NativeDockMoreButton({ inText }: { inText: boolean }) {
  const { editor, tf } = useEditorPlugin(TextAlignPlugin);
  const align = useAlignValue();
  const height = useLineHeight();
  const indent = useIndentButton().props;
  const outdent = useOutdentButton().props;
  const act = (run: () => void) => () => { run(); editor.tf.focus(); };

  const entries = (): NativeMenuEntry[] => {
    const list: NativeMenuEntry[] = [];
    if (inText) {
      list.push(
        {
          label: 'Alignment',
          items: ALIGNMENTS.map((item) => ({
            label: item.label,
            checked: item.value === align,
            run: act(() => tf.textAlign.setNodes(item.value as Alignment)),
          })),
        },
        { label: 'Line height', items: height.options.map(label => ({
          label, checked: label === String(height.value), run: act(() => height.set(label)),
        })) },
        { label: 'Indent', run: () => indent.onClick?.() },
        { label: 'Outdent', run: () => outdent.onClick?.() },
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
              <AlignmentSubmenu />
              <LineHeightSubmenu />
              <IndentItem direction="in" />
              <IndentItem direction="out" />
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

function LineHeightSubmenu() {
  const height = useLineHeight();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger><LineHeightIcon />Line height</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="ignore-click-outside/toolbar">
        <DropdownMenuRadioGroup value={height.value === undefined ? undefined : String(height.value)} onValueChange={height.set}>
          {height.options.map(value => <DropdownMenuRadioItem key={value} value={value} closeOnClick>{value}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function AlignmentSubmenu() {
  const { editor, tf } = useEditorPlugin(TextAlignPlugin);
  const value = useAlignValue();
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

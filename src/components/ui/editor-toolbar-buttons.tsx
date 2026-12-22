'use client';

import type { CSSProperties } from 'react';

import { BoldIcon, HighlighterIcon, ItalicIcon, UnderlineIcon } from '@/components/ui/icons';
import { KEYS } from 'platejs';
import { useEditorReadOnly, useEditorSelector } from 'platejs/react';

import { AskChipiButton } from '@/features/ask-chipi/ask-chipi-button';
import { InlineEquationToolbarButton } from './equation-toolbar-button';
import { FontColorToolbarButton } from './font-color-toolbar-button';
import { LinkToolbarButton } from './link-toolbar-button';
import { MarkToolbarButton } from './mark-toolbar-button';
import { SelectionMoreMenu } from './selection-more-menu';
import { ToolbarGroup } from './toolbar';

/** Marks that color the paper behind text: the color picked here, and the plain highlight (Markdown's, a shortcut's). */
const HIGHLIGHT_MARKS: string[] = [KEYS.backgroundColor, KEYS.highlight];

/**
 * The selection toolbar: what applies to the selected text, in one row that
 * never grows over the page. The rarer marks, text size, line height and
 * comments are in its ⋯ menu, by name (`SelectionMoreMenu`). What applies to
 * the whole paragraph (text style, lists, alignment, indent) and inserting
 * blocks live in the bottom toolbar (`EditorDock`), so the two never show the
 * same control.
 */
export function EditorToolbarButtons() {
  const readOnly = useEditorReadOnly();

  if (readOnly) return null;

  return (
    <div className="flex flex-nowrap items-center [&_.flex-wrap]:flex-nowrap">
      <ToolbarGroup>
        <AskChipiButton />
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
        <FontColorToolbarButton nodeType={KEYS.color} tooltip="Text color">
          <TextColorGlyph />
        </FontColorToolbarButton>
        <FontColorToolbarButton nodeType={KEYS.backgroundColor} clears={HIGHLIGHT_MARKS} tooltip="Highlight color">
          <HighlightGlyph />
        </FontColorToolbarButton>
      </ToolbarGroup>
      <ToolbarGroup>
        <SelectionMoreMenu />
      </ToolbarGroup>
    </div>
  );
}

const colorAt = (editor: { api: { mark: (key: never) => unknown } }, mark: string) => {
  const value = editor.api.mark(mark as never);
  return typeof value === 'string' ? value : undefined;
};

/** A letter over a bar of the text's color. */
function TextColorGlyph() {
  const color = useEditorSelector((editor) => colorAt(editor, KEYS.color), []);
  return (
    <span aria-hidden className="flex w-4 flex-col items-center gap-[2px] text-sm leading-none">
      <span className="font-medium">A</span>
      <span className="h-[3px] w-3.5 rounded-full bg-(--swatch)" style={{ '--swatch': color ?? 'var(--destructive)' } as CSSProperties} />
    </span>
  );
}

/** The highlighter over a bar of the color behind the text. */
function HighlightGlyph() {
  const color = useEditorSelector((editor) => colorAt(editor, KEYS.backgroundColor), []);
  return (
    <span aria-hidden className="flex w-4 flex-col items-center gap-px">
      <HighlighterIcon className="size-3.5" />
      <span className="h-[3px] w-3.5 rounded-full bg-(--swatch)" style={{ '--swatch': color ?? '#facc15' } as CSSProperties} />
    </span>
  );
}

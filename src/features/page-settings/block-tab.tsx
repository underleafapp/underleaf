import type { ReactNode } from 'react';
import type { TElement } from 'platejs';
import { KEYS } from 'platejs';
import type { Alignment } from '@platejs/basic-styles';
import { TextAlignPlugin } from '@platejs/basic-styles/react';
import { useIndentButton, useOutdentButton } from '@platejs/indent/react';
import { useEditorPlugin, useEditorRef, useEditorSelector, useMarkToolbarButton, useMarkToolbarButtonState } from 'platejs/react';
import { useSelectionProp } from '@/components/ui/selection-prop';

import { getBlockType, setBlockType } from '@/components/editor/transforms';
import { BoldIcon, ItalicIcon } from '@/components/ui/icons';
import { Segmented } from '@/components/ui/segmented';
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
  StrikethroughIcon,
  SubscriptIcon,
  SuperscriptIcon,
  UnderlineIcon,
} from '@/components/ui/semantic-icons';
import { turnIntoItems } from '@/components/ui/turn-into-toolbar-button';
import { cn } from '@/lib/utils';
import { BlockOptions, hasNoText, useOptionsBlock } from './block-options';
import { ListOptions, useListItem } from './block-options-text';
import { PanelField, PanelSection, PanelTile } from './page-settings-controls';

const MARKS = [
  { type: KEYS.bold, label: 'Bold', icon: <BoldIcon /> },
  { type: KEYS.italic, label: 'Italic', icon: <ItalicIcon /> },
  { type: KEYS.underline, label: 'Underline', icon: <UnderlineIcon /> },
  { type: KEYS.strikethrough, label: 'Strikethrough', icon: <StrikethroughIcon /> },
  { type: KEYS.code, label: 'Inline code', icon: <InlineCodeIcon /> },
  { type: KEYS.highlight, label: 'Highlight', icon: <HighlightIcon /> },
  { type: KEYS.sup, label: 'Superscript', icon: <SuperscriptIcon />, clear: KEYS.sub },
  { type: KEYS.sub, label: 'Subscript', icon: <SubscriptIcon />, clear: KEYS.sup },
] as const;

const ALIGNMENTS = [
  { value: 'left', label: <AlignTextLeftIcon className="mx-auto size-3.5" />, title: 'Align left' },
  { value: 'center', label: <AlignTextCenterIcon className="mx-auto size-3.5" />, title: 'Center' },
  { value: 'right', label: <AlignTextRightIcon className="mx-auto size-3.5" />, title: 'Align right' },
  { value: 'justify', label: <AlignTextJustifyIcon className="mx-auto size-3.5" />, title: 'Justify' },
] as const;

/** Blocks whose text the Text, Paragraph and Turn into controls act on. */
const TEXT_BLOCKS = new Set<string>([KEYS.p, KEYS.h1, KEYS.h2, KEYS.h3, KEYS.h4, KEYS.h5, KEYS.h6, KEYS.blockquote]);

const ICON_BUTTON = 'flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground aria-pressed:bg-fill-selected aria-pressed:text-foreground [&_svg]:size-4';

/** The block at the caret: its own settings (an image's width, a code block's language, a table's header row), then its text: marks, alignment, indent and what kind of block it is. Settings for the whole document live in the Document tab. */
export function BlockTab() {
  const editor = useEditorRef();
  const hasSelection = useEditorSelector((current) => current.selection !== null, []);
  const blockType = useSelectionProp({ defaultValue: KEYS.p, getProp: (node) => getBlockType(node as TElement) }) ?? KEYS.p;
  const optionsBlock = useOptionsBlock();
  const listItem = useListItem();
  // Marks, alignment and "turn into" act on ordinary text: not on code lines, equations or figures.
  const inText = useEditorSelector((current) => {
    const entry = current.selection ? current.api.block<TElement>() : undefined;
    return entry !== undefined && TEXT_BLOCKS.has(entry[0].type);
  }, []);

  if (!hasSelection) {
    return <p className="px-4 py-6 text-center text-ui text-muted-foreground">Click into the document to change a block.</p>;
  }

  // A figure, a table of contents or a whole-page entry has no text to format: only its own settings.
  if (optionsBlock && hasNoText(optionsBlock)) return <BlockOptions block={optionsBlock} />;
  if (!inText) {
    return optionsBlock
      ? <BlockOptions block={optionsBlock} />
      : <p className="px-4 py-6 text-center text-ui text-muted-foreground">This block has no settings.</p>;
  }

  return (
    <>
      {optionsBlock && <BlockOptions block={optionsBlock} />}
      {listItem && <ListOptions item={listItem} />}
      <PanelSection title="Text">
        <div role="toolbar" aria-label="Text formatting" className="grid grid-cols-8 gap-0.5">
          {MARKS.map((mark) => (
            <MarkToggle key={mark.type} nodeType={mark.type} clear={'clear' in mark ? mark.clear : undefined} label={mark.label}>{mark.icon}</MarkToggle>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="Paragraph">
        <PanelField label="Alignment">
          <AlignmentControl />
        </PanelField>
        <div className="flex gap-0.5 px-1">
          <IndentButton direction="out" />
          <IndentButton direction="in" />
          <button
            type="button"
            title="Clear formatting"
            aria-label="Clear formatting"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor.tf.removeMarks()}
            className={ICON_BUTTON}
          >
            <ClearFormattingIcon />
          </button>
        </div>
      </PanelSection>

      <PanelSection title="Turn into">
        <div className="grid grid-cols-2 gap-0.5">
          {turnIntoItems.map((item) => (
            <PanelTile
              key={item.value}
              icon={item.icon}
              label={item.label}
              pressed={item.value === blockType}
              onSelect={() => {
                setBlockType(editor, item.value);
                editor.tf.focus();
              }}
            />
          ))}
        </div>
      </PanelSection>
    </>
  );
}

function MarkToggle({ nodeType, clear, label, children }: { nodeType: string; clear?: string; label: string; children: ReactNode }) {
  const state = useMarkToolbarButtonState({ clear, nodeType });
  const { props } = useMarkToolbarButton(state);
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={props.pressed} onMouseDown={props.onMouseDown} onClick={props.onClick} className={ICON_BUTTON}>
      {children}
    </button>
  );
}

function IndentButton({ direction }: { direction: 'in' | 'out' }) {
  const indent = useIndentButton();
  const outdent = useOutdentButton();
  const { props } = direction === 'in' ? indent : outdent;
  const label = direction === 'in' ? 'Indent' : 'Outdent';
  return (
    <button type="button" title={label} aria-label={label} onMouseDown={props.onMouseDown} onClick={props.onClick} className={ICON_BUTTON}>
      {direction === 'in' ? <IncreaseIndentIcon /> : <DecreaseIndentIcon />}
    </button>
  );
}

function AlignmentControl() {
  const { editor, tf } = useEditorPlugin(TextAlignPlugin);
  const value = useSelectionProp({ defaultValue: 'left', getProp: (node) => node.align }) ?? 'left';
  const normalized = value === 'start' ? 'left' : value === 'end' ? 'right' : value;
  return (
    <Segmented
      label="Alignment"
      className={cn('[&_button]:flex [&_button]:items-center')}
      value={normalized as (typeof ALIGNMENTS)[number]['value']}
      options={ALIGNMENTS}
      onChange={(align) => {
        tf.textAlign.setNodes(align as Alignment);
        editor.tf.focus();
      }}
    />
  );
}

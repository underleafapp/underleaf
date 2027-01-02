import type { Path, TElement } from 'platejs';
import { KEYS } from 'platejs';
import { useEditorRef, useEditorSelector } from 'platejs/react';
import { getListSiblings, ListStyleType } from '@platejs/list';
import { getSelectedCellEntries } from '@platejs/table';
import { setColumns } from '@platejs/layout';
import { COLUMN_LAYOUTS, matchColumnLayout } from '@underleaf/document-export/column-layout';
import { mediaCaptionText } from '@underleaf/document-export/media-caption';
import { CITATION_STYLES } from '@underleaf/document-core/references';
import { ENTRY_KIND_DEFINITIONS, entryKindOf } from '@underleaf/document-core/entry';

import { CITATION_STYLE_LABELS } from '@/components/ui/bibliography-node';
import { codeBlockLanguages } from '@/components/ui/code-block-languages';
import { Segmented } from '@/components/ui/segmented';
import { TOC_DEFAULT_TITLE, TOC_STYLES, tocMaxLevel, tocStyle } from '@underleaf/document-export/print/toc';
import { CALLOUT_ICON_OPTIONS, resolveCalloutId } from '@underleaf/document-export/callout-icons';
import { CALLOUT_VARIANT_ICONS, CALLOUT_VARIANT_OPTIONS, calloutIconOf, calloutVariantOf, type CalloutVariant } from '@underleaf/document-export/callout-colors';
import { useDocumentStore } from '@/editor/document/store';
import { CellBordersMenu, CellFillMenu } from '@/features/table/table-cell-look';
import { isHeaderRow, setHeaderRow } from '@/features/table/table-handles';
import { cn } from '@/lib/utils';
import { ChoiceField, text, TextField, useBlockSetter, type Fields } from './block-fields';
import { PanelField, PanelRow, PanelSection } from '@/components/ui/inspector';
import { SwitchRow } from './page-settings-controls';

const ALIGNMENTS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
] as const;
const VERTICAL = [
  { value: 'top', label: 'Top' },
  { value: 'middle', label: 'Middle' },
  { value: 'bottom', label: 'Bottom' },
] as const;

export function CodeOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const lang = text((block as Fields).lang) || 'auto';
  return (
    <PanelSection title="Code">
      <ChoiceField label="Language" value={lang} options={codeBlockLanguages} onChange={(value) => set({ lang: value })} />
      <SwitchRow id="code-highlight" label="Syntax highlighting" checked={(block as Fields).highlight !== false} onChange={(highlight) => set({ highlight: highlight ? undefined : false })} />
    </PanelSection>
  );
}

export function CalloutOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  const iconId = resolveCalloutId(calloutIconOf(node));
  const variant = calloutVariantOf(node, iconId);
  return (
    <PanelSection title="Callout">
      <ChoiceField
        label="Kind"
        value={variant}
        options={CALLOUT_VARIANT_OPTIONS.map((option) => ({ value: option.id, label: option.label }))}
        // A kind brings its color and its usual icon; a hand-picked fill gives way to it.
        onChange={(next: CalloutVariant) => set({ variant: next, icon: CALLOUT_VARIANT_ICONS[next], backgroundColor: undefined })}
      />
      <PanelField label="Icon">
        <div role="radiogroup" aria-label="Callout icon" className="grid grid-cols-8 gap-0.5">
          {CALLOUT_ICON_OPTIONS.map((option) => {
            const Icon = option.icon;
            const selected = option.id === iconId;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={option.label}
                title={option.label}
                onClick={() => set({ icon: option.id })}
                className={cn('ui-focus flex h-8 cursor-default items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground', selected && 'bg-fill-selected text-foreground')}
              >
                <Icon className="size-4" strokeWidth={selected ? 2.4 : 1.75} />
              </button>
            );
          })}
        </div>
      </PanelField>
      <TextField label="Title" value={text(node.title)} placeholder="None" onCommit={(title) => set({ title })} />
    </PanelSection>
  );
}

export function TableOptions({ table }: { table: TElement }) {
  const editor = useEditorRef();
  const set = useBlockSetter(table);
  const node = table as TElement & Fields;
  const firstRow = table.children[0] as TElement | undefined;
  const header = firstRow ? isHeaderRow(firstRow) : false;
  const cell = useCellAtCaret();
  const setCell = useBlockSetter(cell ?? table);
  const setCells = (fields: Fields) => {
    const selected = getSelectedCellEntries(editor);
    const paths = selected.length > 0
      ? selected.map(([, path]) => path)
      : cell ? [editor.api.findPath(cell)].filter((path): path is Path => !!path) : [];
    if (paths.length === 0) return;
    editor.tf.withoutNormalizing(() => {
      for (const at of paths) setCell(fields, at);
    });
  };
  const cellNode = cell as (TElement & Fields) | undefined;
  return (
    <>
      <PanelSection title="Table">
        <SwitchRow
          id="block-table-header"
          label="Header row"
          checked={header}
          onChange={(on) => {
            const at = editor.api.findPath(table);
            if (!at) return;
            setHeaderRow(editor, [...at, 0], on);
          }}
        />
        <TextField label="Caption" wide value={mediaCaptionText(node.caption)} placeholder="No caption" onCommit={(caption) => set({ caption: caption === undefined ? undefined : [{ text: caption }] })} />
      </PanelSection>
      {cellNode && (
        <PanelSection title="Cell">
          <PanelRow label="Fill"><CellFillMenu value={text(cellNode.background) || undefined} /></PanelRow>
          <PanelRow label="Borders"><CellBordersMenu /></PanelRow>
          <PanelField label="Text alignment">
            <Segmented label="Cell text alignment" value={text(cellNode.align) || 'left'} options={ALIGNMENTS} onChange={(align) => setCells({ align: align === 'left' ? undefined : align })} />
          </PanelField>
          <PanelField label="Vertical alignment">
            <Segmented label="Cell vertical alignment" value={text(cellNode.verticalAlign) || 'top'} options={VERTICAL} onChange={(verticalAlign) => setCells({ verticalAlign: verticalAlign === 'top' ? undefined : verticalAlign })} />
          </PanelField>
        </PanelSection>
      )}
    </>
  );
}

function useCellAtCaret(): TElement | undefined {
  return useEditorSelector((editor) => {
    if (!editor.selection) return undefined;
    return editor.api.above<TElement>({ match: (node) => (node as TElement).type === KEYS.td || (node as TElement).type === KEYS.th, mode: 'lowest' })?.[0];
  }, []);
}

/** Equation numbering is one switch for the whole document, kept where equations are. */
export function EquationOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const numbered = useDocumentStore((state) => state.publishing.equationNumbering !== false);
  const setPublishing = useDocumentStore((state) => state.setPublishing);
  return (
    <PanelSection title="Equation">
      <SwitchRow
        id="block-equation-numbering"
        label="Number equations"
        checked={numbered}
        onChange={(on) => setPublishing((previous) => {
          const next = { ...previous };
          if (on) delete next.equationNumbering;
          else next.equationNumbering = false;
          return next;
        })}
      />
      <TextField label="Caption" wide value={mediaCaptionText((block as Fields).caption)} placeholder="No caption" onCommit={(caption) => set({ caption })} />
    </PanelSection>
  );
}

export function ColumnsOptions({ block }: { block: TElement }) {
  const editor = useEditorRef();
  const current = matchColumnLayout(block.children.map((column) => (column as Fields).width));
  return (
    <PanelSection title="Side by side">
      <ChoiceField
        label="Layout"
        wide
        value={current?.label ?? 'custom'}
        options={[...COLUMN_LAYOUTS.map((layout) => ({ value: layout.label, label: layout.label })), ...(current ? [] : [{ value: 'custom', label: 'Custom' }])]}
        onChange={(label) => {
          const layout = COLUMN_LAYOUTS.find((candidate) => candidate.label === label);
          const at = editor.api.findPath(block);
          if (layout && at) setColumns(editor, { at, widths: [...layout.widths] });
        }}
      />
    </PanelSection>
  );
}

/** What a caption starts with when switched on, by record kind. */
const ENTRY_CAPTION_START: Partial<Record<string, string>> = { timeline: 'Timeline', signature: 'Agreed and accepted' };

/**
 * A record block's settings: its layout, its caption, its switches and the optional parts it can add. They sit here
 * rather than in a bar over the block, which covered the text above it.
 */
export function EntryOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  const kind = entryKindOf(node);
  const definition = ENTRY_KIND_DEFINITIONS[kind];
  const variant = text(node.variant) || definition.variants[0]!;
  const captionStart = ENTRY_CAPTION_START[kind];
  const toggles = definition.fields.filter((field) => field.input === 'toggle');
  return (
    <PanelSection title={definition.name}>
      {definition.variants.length > 1 && (
        <PanelField label="Layout">
          <Segmented
            label="Layout"
            value={variant}
            options={definition.variants.map((value) => ({ value, label: value.replace(/-/g, ' ').replace(/^./, (first) => first.toUpperCase()) }))}
            onChange={(next) => set({ variant: next === definition.variants[0] ? undefined : next })}
          />
        </PanelField>
      )}
      {captionStart && <SwitchRow id={`entry-caption-${node.id}`} label="Caption" checked={!!text(node.title)} onChange={(on) => set({ title: on ? captionStart : undefined })} />}
      {toggles.map((field) => (
        <SwitchRow key={field.key} id={`entry-${field.key}-${node.id}`} label={field.label} checked={node[field.key] === true} onChange={(on) => set({ [field.key]: on || undefined })} />
      ))}
    </PanelSection>
  );
}

export function BibliographyOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  return (
    <PanelSection title="Bibliography">
      <ChoiceField label="Citation style" wide value={text(node.style) || 'ieee'} options={CITATION_STYLES.map((value) => ({ value, label: CITATION_STYLE_LABELS[value] ?? value }))} onChange={(style) => set({ style })} />
      <TextField label="Title" value={text(node.title)} placeholder="References" onCommit={(title) => set({ title })} />
    </PanelSection>
  );
}

export function TocOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const element = block as Fields;
  const style = tocStyle(element);
  const maxLevel = tocMaxLevel(element);
  return (
    <PanelSection title="Table of contents">
      <TextField label="Title" value={text(element.title)} placeholder={TOC_DEFAULT_TITLE} onCommit={(title) => set({ title })} />
      <ChoiceField label="Style" wide value={style} options={TOC_STYLES.map((option) => ({ value: option.id, label: `${option.label}: ${option.hint}` }))} onChange={(next) => set({ style: next === 'classic' ? undefined : next })} />
      <ChoiceField
        label="Levels"
        value={String(maxLevel)}
        options={[1, 2, 3, 4, 5, 6].map((level) => ({ value: String(level), label: level === 1 ? 'Headings only' : `Down to level ${level}` }))}
        onChange={(next) => set({ depth: Number(next) })}
      />
    </PanelSection>
  );
}

const BULLETS = [
  { value: ListStyleType.Disc, label: '• Disc' },
  { value: ListStyleType.Circle, label: '◦ Circle' },
  { value: ListStyleType.Square, label: '▪ Square' },
] as const;
const NUMBERS = [
  { value: ListStyleType.Decimal, label: '1, 2, 3' },
  { value: ListStyleType.LowerAlpha, label: 'a, b, c' },
  { value: ListStyleType.UpperAlpha, label: 'A, B, C' },
  { value: ListStyleType.LowerRoman, label: 'i, ii, iii' },
  { value: ListStyleType.UpperRoman, label: 'I, II, III' },
] as const;

/** The list item at the caret, if the caret is in a list. */
export function useListItem(): TElement | undefined {
  return useEditorSelector((editor) => {
    if (!editor.selection) return undefined;
    const entry = editor.api.block<TElement>();
    return entry && typeof (entry[0] as Fields).listStyleType === 'string' ? entry[0] : undefined;
  }, []);
}

/** Marker style for the whole list the caret is in, and where its numbering starts. */
export function ListOptions({ item }: { item: TElement }) {
  const editor = useEditorRef();
  const node = item as TElement & Fields;
  const style = text(node.listStyleType);
  const numbered = NUMBERS.some((option) => option.value === style);
  const todo = style === 'todo';
  const siblings = () => {
    const at = editor.api.findPath(item);
    return at ? getListSiblings(editor, [item, at], { current: true, previous: true, next: true }) : [];
  };
  const first = () => siblings()[0];
  const firstNode = first()?.[0] as Fields | undefined;
  const start = typeof firstNode?.listRestart === 'number'
    ? (firstNode.listRestart as number)
    : typeof firstNode?.listRestartPolite === 'number'
      ? (firstNode.listRestartPolite as number)
      : 1;
  const setStyle = (listStyleType: string) => editor.tf.withoutNormalizing(() => {
    for (const [, path] of siblings()) editor.tf.setNodes({ listStyleType } as Partial<TElement>, { at: path });
  });
  if (todo) return null;
  return (
    <PanelSection title={numbered ? 'Numbered list' : 'Bulleted list'}>
      <ChoiceField label="Marker" value={style} options={numbered ? NUMBERS : BULLETS} onChange={setStyle} />
      {numbered && (
        <TextField
          label="Start at"
          value={String(start)}
          onCommit={(value) => {
            const entry = first();
            const n = Number(value);
            if (!entry) return;
            if (!value || n === 1) editor.tf.unsetNodes(['listRestart', 'listRestartPolite'], { at: entry[1] });
            else if (Number.isInteger(n) && n > 0) {
              editor.tf.unsetNodes('listRestartPolite', { at: entry[1] });
              editor.tf.setNodes({ listRestart: n } as Partial<TElement>, { at: entry[1] });
            }
          }}
        />
      )}
    </PanelSection>
  );
}

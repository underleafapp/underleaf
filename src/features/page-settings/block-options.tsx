import type { TElement } from 'platejs';
import { KEYS } from 'platejs';
import { useEditorSelector } from 'platejs/react';

import { Segmented } from '@/components/ui/segmented';
import {
  DIVIDER_COLORS,
  DIVIDER_VARIANTS,
  DIVIDER_WIDTHS,
  dividerColor,
  dividerVariant,
  dividerWidth,
} from '@/components/ui/divider-style';
import { ChoiceField, useBlockSetter, type Fields } from './block-fields';
import { FIGURES, FigureOptions } from './block-options-figures';
import {
  BibliographyOptions,
  CalloutOptions,
  CodeOptions,
  ColumnsOptions,
  EntryOptions,
  EquationOptions,
  TableOptions,
  TheoremOptions,
  TocOptions,
} from './block-options-text';
import { PanelField, PanelSection } from '@/components/ui/inspector';

/** Blocks with settings of their own. The innermost one at the caret wins, so a table inside a callout shows the table. */
const WITH_OPTIONS = new Set<string>([
  ...Object.keys(FIGURES), KEYS.codeBlock, KEYS.table, KEYS.equation, KEYS.callout, KEYS.columnGroup, KEYS.toc, KEYS.hr, 'theorem', 'entry', 'bibliography',
]);

/** Subscribe only to availability so typing does not redraw the whole sidebar. */
export function useHasBlockOptions() {
  return useEditorSelector((editor) => !!editor.selection && !!editor.api.above<TElement>({
    match: (node) => WITH_OPTIONS.has((node as TElement).type) || typeof (node as TElement).listStyleType === 'string',
  }), []);
}

/** The innermost block at the caret that has settings of its own, if any. */
export function useOptionsBlock(): TElement | undefined {
  return useEditorSelector((editor) => {
    if (!editor.selection) return undefined;
    return editor.api.above<TElement>({ match: (node) => WITH_OPTIONS.has((node as TElement).type), mode: 'lowest' })?.[0];
  }, []);
}

/**
 * Settings that belong to one block (an image's width, a diagram's colors, a
 * code block's language, a table's header row), shown
 * while the caret is in it. Content edited in place on the page (chart data,
 * entry fields, bibliography entries) stays there.
 */
export function BlockOptions({ block }: { block: TElement }) {
  const type = block.type;
  if (type in FIGURES) return <FigureOptions block={block} />;
  switch (type) {
    case KEYS.codeBlock: return <CodeOptions block={block} />;
    case KEYS.table: return <TableOptions table={block} />;
    case KEYS.equation: return <EquationOptions block={block} />;
    case KEYS.callout: return <CalloutOptions block={block} />;
    case KEYS.columnGroup: return <ColumnsOptions block={block} />;
    case KEYS.toc: return <TocOptions block={block} />;
    case KEYS.hr: return <DividerOptions block={block} />;
    case 'theorem': return <TheoremOptions block={block} />;
    case 'entry': return <EntryOptions block={block} />;
    case 'bibliography': return <BibliographyOptions block={block} />;
    default: return null;
  }
}

/** A divider's line, color and length. Defaults are stored as no field, so a plain divider stays `---` in Markdown. */
function DividerOptions({ block }: { block: TElement }) {
  const set = useBlockSetter(block);
  const node = block as TElement & Fields;
  const variant = dividerVariant(node);
  return (
    <PanelSection title="Divider">
      <ChoiceField
        label="Style"
        value={variant}
        options={DIVIDER_VARIANTS}
        onChange={(next) => set({ variant: next === 'solid' ? undefined : next, style: undefined })}
      />
      {variant !== 'space' && (
        <>
          <PanelField label="Color">
            <Segmented label="Divider color" value={dividerColor(node)} options={DIVIDER_COLORS} onChange={(color) => set({ color: color === 'rule' ? undefined : color })} />
          </PanelField>
          <PanelField label="Length">
            <Segmented label="Divider length" value={dividerWidth(node)} options={DIVIDER_WIDTHS} onChange={(width) => set({ width: width === 'full' ? undefined : width })} />
          </PanelField>
        </>
      )}
    </PanelSection>
  );
}

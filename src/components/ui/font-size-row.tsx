import * as React from 'react';

import { FontSizePlugin } from '@platejs/basic-styles/react';
import { styleValuesOf } from '@underleaf/document-core/style';
import { resolveTheme } from '@underleaf/document-core/theme';
import { TextAaIcon } from '@underleaf/document-export/product-icons';
import { KEYS, type TElement } from 'platejs';
import { useEditorPlugin, useEditorSelector, type PlateEditor } from 'platejs/react';

import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';

import { fontSizePixels, parsePointsInput, pointsOf, stepPoints } from './font-size-value';
import { DecreaseIcon, IncreaseIcon } from './semantic-icons';

/** The size the document gives a block, in points: its text size, times the heading's step. */
function documentPoints(blockType: string | undefined): number {
  const { publishing } = useDocumentStore.getState();
  const body = styleValuesOf(publishing).layout.fontSize;
  const level = /^h([1-6])$/.exec(blockType ?? '')?.[1];
  const scale = level ? resolveTheme(publishing).scale[Number(level) - 1] ?? 1 : 1;
  return pointsOf((body * scale * 4) / 3);
}

/** The size of the text at the start of the selection as drawn on the page, in points. */
function drawnPoints(editor: PlateEditor): number | undefined {
  if (!editor.selection) return;
  const start = editor.api.start(editor.selection);
  const entry = start && editor.api.node(start.path);
  const element = entry && editor.api.toDOMNode(entry[0] as never);
  const pixels = element ? Number.parseFloat(window.getComputedStyle(element).fontSize) : Number.NaN;
  return pixels > 0 ? pointsOf(pixels) : undefined;
}

/**
 * Text size in the selection toolbar's menu: the size on the page in points, one point smaller or larger, any size
 * typed in, and Reset to the document's own size once the text has one of its own.
 */
export function FontSizeRow({ className }: { className?: string }) {
  const { editor, tf } = useEditorPlugin(FontSizePlugin);
  const own = useEditorSelector((editor) => {
    const [block] = editor.api.block<TElement>() ?? [];
    const pixels = fontSizePixels(editor.api.marks()?.[KEYS.fontSize]) ?? fontSizePixels(block?.fontSize);
    return pixels === undefined ? undefined : pointsOf(pixels);
  }, []);
  const blockType = useEditorSelector((editor) => editor.api.block<TElement>()?.[0]?.type, []);
  const where = useEditorSelector((editor) => {
    const sel = editor.selection;
    return sel ? `${sel.anchor.path.join(',')}:${sel.anchor.offset}-${sel.focus.path.join(',')}:${sel.focus.offset}` : '';
  }, []);
  const hasOwn = useEditorSelector(
    (editor) => !!editor.selection && editor.api.some({ match: (node) => (node as { fontSize?: unknown }).fontSize !== undefined }),
    [],
  );
  const [drawn, setDrawn] = React.useState<number | undefined>(undefined);
  React.useEffect(() => {
    // The page draws a change first; then its size can be read.
    const frame = requestAnimationFrame(() => setDrawn(drawnPoints(editor)));
    return () => cancelAnimationFrame(frame);
  }, [editor, own, blockType, where]);
  const shown = own ?? drawn ?? documentPoints(blockType);
  const [draft, setDraft] = React.useState<string | null>(null);

  const apply = (points: number) => {
    if (points !== shown) tf.fontSize.addMark(`${points}pt`);
  };
  const commit = () => {
    if (draft === null) return;
    const points = parsePointsInput(draft);
    if (points !== undefined) apply(points);
    setDraft(null);
  };
  const step = (by: 1 | -1) => {
    setDraft(null);
    apply(stepPoints(shown, by));
  };
  const reset = () => {
    setDraft(null);
    editor.tf.withoutNormalizing(() => {
      editor.tf.removeMarks(KEYS.fontSize);
      editor.tf.unsetNodes(KEYS.fontSize, { match: (node) => (node as TElement).fontSize !== undefined });
    });
  };
  const keepSelection = (event: React.MouseEvent) => event.preventDefault();
  const stepButton = 'flex size-6 items-center justify-center rounded-md hover:bg-fill-pressed [&_svg]:size-3.5';

  return (
    <div role="group" aria-label="Text size" className={cn('flex items-center gap-1 py-0.5 pr-1 pl-[9px] text-ui', className)}>
      <TextAaIcon className="size-4 shrink-0" />
      <span className="mr-auto pr-3 pl-[3px]">Text size</span>
      {hasOwn && (
        <button type="button" onMouseDown={keepSelection} onClick={reset} className="rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-fill-hover hover:text-foreground">
          Reset
        </button>
      )}
      <div className="flex items-center rounded-md bg-fill-hover">
        <button type="button" aria-label="Decrease font size" onMouseDown={keepSelection} onClick={() => step(-1)} className={stepButton}>
          <DecreaseIcon />
        </button>
        <input
          aria-label="Font size in points"
          className="h-6 w-12 bg-transparent text-center tabular-nums outline-none focus:bg-background"
          data-plate-focus="true"
          inputMode="decimal"
          type="text"
          value={draft ?? `${shown} pt`}
          onFocus={(event) => {
            setDraft(String(shown));
            event.currentTarget.select();
          }}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            // The menu around it would take letters and arrows for itself.
            if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
              // The number stays selected, so another can be tried right away.
              const points = parsePointsInput(event.currentTarget.value) ?? shown;
              const input = event.currentTarget;
              setDraft(String(points));
              requestAnimationFrame(() => input.select());
            }
          }}
        />
        <button type="button" aria-label="Increase font size" onMouseDown={keepSelection} onClick={() => step(1)} className={stepButton}>
          <IncreaseIcon />
        </button>
      </div>
    </div>
  );
}

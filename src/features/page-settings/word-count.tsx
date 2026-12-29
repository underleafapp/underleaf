import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useEditorRef, useEditorSelector } from 'platejs/react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useDocumentStore, type SaveState } from '@/editor/document/store';
import { countWords, documentStats } from './document-stats';
import { selectedWords } from './selection-words';
import { PanelSection } from '@/components/ui/inspector';

const SAVE_LABELS: Record<SaveState, string> = {
  idle: 'Saved',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
};

const NUMBER = new Intl.NumberFormat();

/** Counts and facts about the document. Updates as you type. */
function DocumentStats() {
  const value = useEditorSelector((editor) => editor.children, []);
  const stats = useMemo(() => documentStats(value), [value]);
  const createdAt = useDocumentStore((s) => s.createdAt);
  const saveStatus = useDocumentStore((s) => s.saveStatus);
  const dirty = useDocumentStore((s) => s.globalRevision !== s.savedRevision);
  const created = createdAt ? new Date(createdAt) : null;

  return (
    <>
      <PanelSection title="Length">
        <Stat label="Words" value={NUMBER.format(stats.words)} />
        <Stat label="Characters" value={NUMBER.format(stats.characters)} />
        <Stat label="Reading time" value={stats.readingMinutes === 0 ? '—' : `${stats.readingMinutes} min`} />
      </PanelSection>
      <PanelSection title="Contents">
        <Stat label="Headings" value={NUMBER.format(stats.headings)} />
        <Stat label="Figures" value={NUMBER.format(stats.figures)} />
        <Stat label="Tables" value={NUMBER.format(stats.tables)} />
        <Stat label="Equations" value={NUMBER.format(stats.equations)} />
      </PanelSection>
      <PanelSection title="Document">
        {created && !Number.isNaN(created.getTime()) && (
          <Stat label="Created" value={created.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} />
        )}
        <Stat label="Status" value={dirty && saveStatus !== 'saving' && saveStatus !== 'error' ? 'Unsaved changes' : SAVE_LABELS[saveStatus]} />
      </PanelSection>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3 px-1 text-ui">
      <span className="text-foreground/85">{label}</span>
      <span className="tabular-nums text-muted-foreground">{value}</span>
    </div>
  );
}

/** The count waits for a pause this long, so it never competes with typing. */
const COUNT_DELAY_MS = 250;

/** Below this desk width the toolbar needs the bottom edge for itself. */
const WORD_COUNT_MIN_DESK_PX = 720;
/** Desk the count takes from the left edge, for the toolbar beside it. */
const WORD_COUNT_RESERVE_PX = 120;

/** Desk kept clear for the word count on a desk `deskWidth` wide, 0 where it does not show. */
export function wordCountReserve(deskWidth: number): number {
  return deskWidth >= WORD_COUNT_MIN_DESK_PX ? WORD_COUNT_RESERVE_PX : 0;
}

/**
 * The document's words, quietly in the bottom left corner: "614 words", or "8 of 614 words" while text is selected.
 * Click it for every count.
 */
export function WordCount({ className, style }: { className?: string; style?: CSSProperties }) {
  const editor = useEditorRef();
  const value = useEditorSelector((current) => current.children, []);
  const selectionKey = useEditorSelector((current) => {
    const sel = current.selection;
    if (!sel || current.api.isCollapsed()) return '';
    return `${sel.anchor.path.join(',')}:${sel.anchor.offset}-${sel.focus.path.join(',')}:${sel.focus.offset}`;
  }, []);
  const [counts, setCounts] = useState(() => ({ words: countWords(value), selected: undefined as number | undefined }));
  useEffect(() => {
    const timer = window.setTimeout(() => setCounts({ words: countWords(editor.children), selected: selectedWords(editor) }), COUNT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [editor, value, selectionKey]);
  const { words, selected } = counts;
  const total = `${NUMBER.format(words)} ${words === 1 ? 'word' : 'words'}`;
  return (
    <Popover>
      <PopoverTrigger
        render={<button type="button" />}
        aria-label={`${selected === undefined ? '' : `${NUMBER.format(selected)} of `}${total}. Show document statistics`}
        // The selection being counted stays as it is.
        onMouseDown={(event) => event.preventDefault()}
        data-underleaf-ui
        className={cn('ui-focus h-7 rounded-md px-2 text-xs tabular-nums text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground aria-expanded:bg-fill-selected aria-expanded:text-foreground print:hidden', className)}
        style={style}
      >
        {selected === undefined ? total : `${NUMBER.format(selected)} of ${total}`}
      </PopoverTrigger>
      <PopoverContent align="start" side="top" aria-label="Document statistics" className="max-h-[70dvh] w-64 overflow-auto p-0">
        <DocumentStats />
      </PopoverContent>
    </Popover>
  );
}

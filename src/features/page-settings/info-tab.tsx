import { useMemo } from 'react';
import { useEditorSelector } from 'platejs/react';

import { useDocumentStore, type SaveState } from '@/editor/document/store';
import { documentStats } from './document-stats';
import { PanelSection } from './page-settings-controls';

const SAVE_LABELS: Record<SaveState, string> = {
  idle: 'Saved',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
  conflict: 'Changed elsewhere',
};

const NUMBER = new Intl.NumberFormat();

/** Counts and facts about the document. Updates as you type. */
export function InfoTab() {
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

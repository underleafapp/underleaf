import { useState, type CSSProperties } from 'react';

import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';

/**
 * The document's name in the header. Double-click to rename it: Enter or
 * leaving the field keeps the new name, Escape puts the old one back.
 * Read-only documents show the name only.
 */
export function DocumentTitle({ className, editable, style }: { className?: string; editable: boolean; style?: CSSProperties }) {
  const stored = useDocumentStore((s) => s.title);
  const setTitle = useDocumentStore((s) => s.setTitle);
  const title = stored || 'Untitled document';
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    if (next && next !== stored) setTitle(next);
  };

  if (draft !== null) {
    return (
      <input
        aria-label="Document name"
        data-tour="title"
        autoFocus
        value={draft}
        style={style}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); commit(); }
          else if (event.key === 'Escape') { event.preventDefault(); setDraft(null); }
        }}
        className={cn(className, 'rounded-md bg-background text-center outline-none ring-1 ring-line-strong focus-visible:ring-brand [-webkit-app-region:no-drag]')}
      />
    );
  }

  return (
    <span
      data-tour="title"
      style={style}
      title={editable ? 'Double-click to rename' : undefined}
      onDoubleClick={editable ? () => setDraft(title) : undefined}
      className={cn(className, 'truncate select-none', editable ? 'cursor-text [-webkit-app-region:no-drag]' : 'pointer-events-none')}
    >
      {title}
    </span>
  );
}

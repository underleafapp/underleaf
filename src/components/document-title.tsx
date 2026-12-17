import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';

/**
 * The document's name in the header. Double-click to rename it (or Tab to it and press Enter): Enter or
 * leaving the field keeps the new name, Escape puts the old one back, and focus comes back to the name.
 * Read-only documents show the name only.
 */
export function DocumentTitle({ className, editable, style }: { className?: string; editable: boolean; style?: CSSProperties }) {
  const stored = useDocumentStore((s) => s.title);
  const setTitle = useDocumentStore((s) => s.setTitle);
  const title = stored || 'Untitled document';
  const [draft, setDraft] = useState<string | null>(null);
  const nameRef = useRef<HTMLSpanElement>(null);
  // After a rename by keyboard, focus goes back to the name rather than to the page's body.
  const refocus = useRef(false);
  useEffect(() => {
    if (draft === null && refocus.current) {
      refocus.current = false;
      nameRef.current?.focus();
    }
  }, [draft]);

  const commit = (byKey = false) => {
    if (draft === null) return;
    const next = draft.trim();
    refocus.current = byKey;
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
        onBlur={() => commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); commit(true); }
          else if (event.key === 'Escape') { event.preventDefault(); refocus.current = true; setDraft(null); }
        }}
        className={cn(className, 'rounded-md bg-background text-center outline-none ring-1 ring-line-strong focus-visible:ring-brand [-webkit-app-region:no-drag]')}
      />
    );
  }

  return (
    <span
      ref={nameRef}
      data-tour="title"
      style={style}
      title={editable ? 'Double-click to rename' : undefined}
      {...(editable ? { tabIndex: 0, role: 'button', 'aria-label': `Document name: ${title}. Press Enter to rename.` } : {})}
      onDoubleClick={editable ? () => setDraft(title) : undefined}
      onKeyDown={editable ? (event) => {
        if (event.key === 'Enter' || event.key === 'F2' || event.key === ' ') { event.preventDefault(); setDraft(title); }
      } : undefined}
      className={cn(className, 'truncate select-none', editable ? 'cursor-text rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [-webkit-app-region:no-drag]' : 'pointer-events-none')}
    >
      {title}
    </span>
  );
}

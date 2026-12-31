import type { Ref, CSSProperties } from 'react';
import { CaretLeftIcon, CaretRightIcon, XIcon } from '@underleaf/document-export/product-icons';

import { Button } from '@/components/ui/button';
import { Toolbar } from '@/components/ui/toolbar';
import { decideChanges, goToChange, useReviewStore } from './review-store';

/** Whether the review bar is up, in the editing toolbar's place. An agent still writing is left to finish first. */
export function useReviewing(agentWorking: boolean): boolean {
  return useReviewStore((state) => state.items.length > 0 && !state.hidden) && !agentWorking;
}

const NAMES = { block: '', settings: 'Document settings', rest: 'Everything else' } as const;

/** The toolbar's own buttons are plain; this one stays in the accent. */
const KEEP = 'bg-brand-solid! text-brand-ink! hover:bg-brand-hover! active:bg-brand-pressed!';

/** Steps through what agents changed, and keeps or undoes it: one change at a time, or all of it. */
export function ReviewBar({ ref, style, compact }: { ref?: Ref<HTMLDivElement>; style?: CSSProperties; compact?: boolean }) {
  const { items, at, busy } = useReviewStore();
  const current = items[at];
  if (!current) return null;
  const many = items.length > 1;
  const name = NAMES[current.kind];
  return (
    <Toolbar
      ref={ref}
      style={style}
      aria-label="Review changes"
      data-underleaf-ui
      className="native-toolbar pointer-events-auto max-w-full justify-center gap-0.5"
    >
      <div className={compact && many ? 'flex w-full items-center justify-center' : 'flex min-w-0 items-center'}>
      {many && <Button size="icon-sm" variant="ghost" aria-label="Previous change" onClick={() => goToChange(-1)}><CaretLeftIcon className="size-4" /></Button>}
      <button type="button" aria-live="polite" title="Show this change" onClick={() => goToChange(0)} className="ui-focus truncate px-2 text-ui font-medium tabular-nums">
        {many ? compact ? `${at + 1} / ${items.length}` : `Change ${at + 1} of ${items.length}` : name || '1 change'}
        {many && name && <span className="font-normal text-muted-foreground"> · {name}</span>}
      </button>
      {many && <Button size="icon-sm" variant="ghost" aria-label="Next change" onClick={() => goToChange(1)}><CaretRightIcon className="size-4" /></Button>}
      </div>
      {(!compact || !many) && <Separator />}
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decideChanges(true, current)}>Undo</Button>
      <Button size="sm" variant={many ? 'secondary' : 'brand'} className={many ? undefined : KEEP} disabled={busy} onClick={() => void decideChanges(false, current)}>Keep</Button>
      {many && (
        <>
          <Separator />
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decideChanges(true)}>Undo All</Button>
          <Button size="sm" variant="brand" className={KEEP} disabled={busy} onClick={() => void decideChanges(false)}>Keep All</Button>
        </>
      )}
      <Separator />
      <Button size="icon-sm" variant="ghost" aria-label="Review later" title="Review later" onClick={() => useReviewStore.setState({ hidden: true })}><XIcon className="size-3.5" /></Button>
    </Toolbar>
  );
}

function Separator() {
  return <div aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />;
}

import { useState } from 'react';
import { CaretLeftIcon, CaretRightIcon } from '@underleaf/document-export/product-icons';
import { Button } from '@/components/ui/button';
import { jumpToBlock } from '@/features/block-jump/block-jump';
import type { Group, Submit } from './document-review';

// Compact Markdown carries a block anchor. Hide only this block's own trailing ID.
function previewText(value: string | undefined, id: string) {
  const text = value?.trimEnd() ?? '';
  const anchor = '{#' + id + '}';
  return text.endsWith(anchor) ? text.slice(0, -anchor.length).trimEnd() : text;
}

export function netChanges(group: Group) {
  // Several commits may refine the same paragraph. Show its net edit once.
  const byId = new Map<string, Group['changes'][number]>();
  for (const change of group.changes) {
    if (!change.id) continue;
    const previous = byId.get(change.id);
    byId.set(change.id, previous ? { ...previous, after: change.after } : change);
  }
  return [...byId.values()].map(({ id, before, after }) => ({
    id,
    before: previewText(before, id),
    after: previewText(after, id),
  }));
}

export function ChangeReview({
  group,
  submit,
  index,
  onIndexChange,
}: {
  group: Group;
  submit: Submit;
  index: number;
  onIndexChange: (index: number) => void;
}) {
  const [busy, setBusy] = useState(false);
  const changes = netChanges(group);
  const at = Math.min(index, changes.length - 1);
  const current = changes[at];
  const go = (step: number) => {
    const next = (at + step + changes.length) % changes.length;
    onIndexChange(next);
    jumpToBlock(changes[next].id);
  };
  const decide = async (action: 'review_undo' | 'review_accept', blockId?: string) => {
    setBusy(true);
    try {
      await submit({ action, reviewId: group.reviewId, ...(blockId ? { blockId } : {}) });
    } finally {
      setBusy(false);
    }
  };
  const multiple = changes.length > 1 || group.settings || group.truncated;
  return (
    <article className="space-y-2 border-t py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 font-medium">{group.label}</h3>
        {changes.length > 1 && (
          <div className="flex shrink-0 items-center gap-1 text-muted-foreground">
            <Button size="icon-sm" variant="ghost" aria-label="Previous change" onClick={() => go(-1)}>
              <CaretLeftIcon className="size-4" />
            </Button>
            <span className="tabular-nums">
              {at + 1} / {changes.length}
            </span>
            <Button size="icon-sm" variant="ghost" aria-label="Next change" onClick={() => go(1)}>
              <CaretRightIcon className="size-4" />
            </Button>
          </div>
        )}
      </div>
      {current && (
        <>
          <button
            className="max-h-52 w-full overflow-auto rounded-md bg-fill-hover p-2 text-left whitespace-pre-wrap"
            onClick={() => jumpToBlock(current.id)}
          >
            {current.before && <del className="dt-diff-del block">{current.before}</del>}
            {current.after && <ins className="dt-diff-add block no-underline">{current.after}</ins>}
            {!current.before && !current.after && 'Block formatting changed'}
          </button>
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => decide('review_undo', current.id)}>
              Undo edit
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => decide('review_accept', current.id)}
            >
              Keep edit
            </Button>
          </div>
        </>
      )}
      {group.settings && <p className="text-muted-foreground">Document settings changed.</p>}
      {group.truncated && (
        <p className="text-muted-foreground">Group actions include changes shown only in version history.</p>
      )}
      {(multiple || !current) && (
        <div className="flex justify-end gap-1 border-t pt-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => decide('review_undo')}>
            Undo all in group
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => decide('review_accept')}>
            Keep all in group
          </Button>
        </div>
      )}
    </article>
  );
}

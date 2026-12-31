import { useMemo } from 'react';

import { DiffTicks } from '@/components/detent/ui/DiffTicks';
import { Button } from '@/components/ui/button';
import { openReview } from '@/features/review/review-store';
import type { AgentTurn } from './local-agent-store';
import { blockCount } from './turn-changes';

const RESULT: Record<string, string> = {
  accepted: 'Kept',
  undone: 'Undone',
  'partly-undone': 'Partly undone',
};

/** "Changed 3 blocks", "Changed 3 blocks and the settings", "Changed the settings", "Moved blocks". */
function changeSummary(blocks: number, moved: boolean, settings: boolean): string {
  const parts = [...(blocks > 0 ? [blockCount(blocks)] : []), ...(settings ? ['the settings'] : [])];
  if (parts.length === 0) return moved ? 'Moved blocks' : 'Changed nothing';
  return `Changed ${parts.join(' and ')}${moved ? ', moved blocks' : ''}`;
}

/** What a turn changed, in one line. The changes themselves are kept or undone on the page (features/review). */
export function TurnReviewRow({ turn }: { turn: AgentTurn }) {
  const changes = turn.changes;
  const counts = useMemo(() => {
    const count = (kind: string) => (changes ?? []).filter((change) => change.kind === kind).length;
    return { added: count('added'), changed: count('changed'), removed: count('removed') };
  }, [changes]);
  return (
    <div className="flex animate-fade-in flex-col gap-1 surface-inset px-2.5 py-2">
      <div className="flex min-h-6 items-center gap-2">
        <DiffTicks added={counts.added} changed={counts.changed} removed={counts.removed} />
        <span className="min-w-0 truncate text-xs font-medium text-foreground">
          {changeSummary(changes?.length ?? 0, Boolean(turn.order), Boolean(turn.settings))}
        </span>
        {turn.review === 'pending'
          ? <Button size="xs" variant="ghost" type="button" className="ml-auto text-brand" onClick={() => openReview(turn.id)}>Review</Button>
          : <span className="ml-auto shrink-0 text-xs text-muted-foreground">{RESULT[turn.review ?? ''] ?? ''}</span>}
      </div>
      {turn.reviewNote && <p className="text-xs text-muted-foreground">{turn.reviewNote}</p>}
    </div>
  );
}

import { ArrowCounterClockwiseIcon, CheckIcon } from '@phosphor-icons/react';

import { cn } from '@/lib/utils';
import { getDocumentBridge } from './document-bridge';
import { useLocalAgentStore, type AgentTurn } from './local-agent-store';
import { blockCount, type BlockChange } from './turn-changes';

/** The blocks of a turn that are still on the page. */
function liveIds(changes: readonly BlockChange[]): string[] {
  const present = new Set((getDocumentBridge()?.read() ?? []).map((node) => node.id));
  return changes.filter((change) => change.kind !== 'removed' && present.has(change.id)).map((change) => change.id);
}

function blockElement(id: string): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-block-id]')).find((node) => node.dataset.blockId === id);
}

/** Scrolls to the turn's first block on the page and lets it glow for a moment. */
function jumpTo(turn: AgentTurn) {
  const ids = liveIds(turn.changes ?? []);
  const first = ids.map(blockElement).find(Boolean);
  if (!first) return;
  first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  for (const id of ids) blockElement(id)?.animate(
    [{ backgroundColor: 'color-mix(in oklab, var(--brand) 22%, transparent)' }, { backgroundColor: 'transparent' }],
    { duration: 1400, easing: 'ease-out' },
  );
}

const RESULT: Record<string, string> = { accepted: 'Kept', undone: 'Undone', 'partly-undone': 'Undone, with some blocks left' };

/** Accept or Undo for a turn that changed the document. */
export function TurnReviewRow({ turn }: { turn: AgentTurn }) {
  const accept = useLocalAgentStore((state) => state.acceptTurn);
  const undo = useLocalAgentStore((state) => state.undoTurn);
  const running = useLocalAgentStore((state) => state.running);
  const changes = turn.changes ?? [];
  const pending = turn.review === 'pending';
  const button = 'flex h-6 items-center gap-1 rounded-full px-2 text-2xs transition-colors';
  return (
    <div className="flex animate-fade-in flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className="rounded-full px-1 text-2xs text-muted-foreground hover:bg-fill-hover hover:text-foreground" title="Show the changes on the page" onClick={() => jumpTo(turn)}>
          Changed {blockCount(changes.length)}
        </button>
        {pending ? (
          <>
            <button type="button" disabled={running} className={cn(button, 'text-muted-foreground hover:bg-fill-hover hover:text-foreground disabled:opacity-40')} onClick={() => undo(turn.id)}>
              <ArrowCounterClockwiseIcon className="size-3" /> Undo
            </button>
            <button type="button" disabled={running} className={cn(button, 'bg-fill-selected text-foreground hover:bg-fill-pressed disabled:opacity-40')} onClick={() => accept(turn.id)}>
              <CheckIcon className="size-3" /> Accept
            </button>
          </>
        ) : (
          <span className="text-2xs text-ink-faint">{RESULT[turn.review ?? ''] ?? ''}</span>
        )}
      </div>
      {turn.reviewNote && <p className="text-2xs text-ink-faint">{turn.reviewNote}</p>}
    </div>
  );
}

/** A soft wash behind the blocks that turns still waiting for a decision changed. */
export function PendingHighlights({ turns }: { turns: readonly AgentTurn[] }) {
  const ids = turns.filter((turn) => turn.review === 'pending').flatMap((turn) => turn.changes ?? []).filter((change) => change.kind !== 'removed').map((change) => change.id);
  if (ids.length === 0) return null;
  const selector = [...new Set(ids)].filter((id) => /^[\w-]+$/.test(id)).map((id) => `[data-block-id="${id}"]`).join(',');
  if (!selector) return null;
  return <style>{`${selector}{background-color:color-mix(in oklab,var(--brand) 9%,transparent);box-shadow:-3px 0 0 color-mix(in oklab,var(--brand) 55%,transparent);border-radius:4px;transition:background-color .3s}`}</style>;
}

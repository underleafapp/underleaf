import { toast } from 'sonner';
import { create } from 'zustand';

import { jumpToBlock } from '@/features/block-jump/block-jump';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { SETTINGS_CHANGE } from '@/features/local-agent/turn-changes';
import type { Group, GroupOriginals, ReviewItem } from './review-items';

export type ReviewRequest = Record<string, unknown>;

interface ReviewState {
  /** Changes agents in other apps made to the file, and each block as it was before them. */
  groups: Group[];
  originals: Record<string, GroupOriginals>;
  /** Sends a decision to the engine; false when it was refused (the person has been told why). */
  submit?: (request: ReviewRequest) => Promise<boolean>;
  /** Everything waiting for a decision, in page order. */
  items: ReviewItem[];
  at: number;
  /** The person put the review bar away to write; the changes stay marked. */
  hidden: boolean;
  busy: boolean;
  /** Scrolls to each change as it is made. */
  follow: boolean;
}

/** The one review of what agents changed: the marks on the page and the bar that keeps or undoes them. */
export const useReviewStore = create<ReviewState>(() => ({ groups: [], originals: {}, items: [], at: 0, hidden: false, busy: false, follow: false }));

const { getState, setState } = useReviewStore;

/** Takes the new list; the bar comes back when there is something the person has not seen. */
export function setReviewItems(items: ReviewItem[]): void {
  const { items: had, at, hidden } = getState();
  const known = new Set(had.map((item) => item.id));
  const fresh = items.some((item) => !known.has(item.id));
  const current = had[at]?.id;
  const kept = items.findIndex((item) => item.id === current);
  setState({ items, at: kept >= 0 ? kept : Math.min(at, Math.max(0, items.length - 1)), hidden: hidden && !fresh && items.length > 0 });
}

function jump(item: ReviewItem | undefined): void {
  if (item?.kind === 'block' && !jumpToBlock(item.id) && item.prev) jumpToBlock(item.prev);
}

export function goToChange(step: number): void {
  const { items, at } = getState();
  if (items.length === 0) return;
  const next = (at + step + items.length) % items.length;
  setState({ at: next });
  jump(items[next]);
}

/** Shows the bar at the first change of a turn, from its link in the conversation. */
export function openReview(turn?: string): void {
  const { items } = getState();
  const at = Math.max(0, items.findIndex((item) => !turn || item.turns.includes(turn)));
  setState({ hidden: false, at });
  jump(items[at]);
}

/** Keeps or undoes one change, or all of them. The newest change to a block goes first, so an undo unwinds in order. */
export async function decideChanges(undo: boolean, only?: ReviewItem): Promise<void> {
  const { items, submit, busy } = getState();
  if (busy) return;
  const chosen = only ? [only] : items;
  const action = undo ? 'review_undo' : 'review_accept';
  setState({ busy: true });
  try {
    const agent = useLocalAgentStore.getState();
    const turns = agent.turns.map((turn) => turn.id).reverse().filter((id) => chosen.some((item) => item.turns.includes(id)));
    for (const id of turns) {
      if (!only) { if (undo) agent.undoTurn(id); else agent.acceptTurn(id); }
      else agent.decideChange(id, only.id, undo);
      const note = undo ? useLocalAgentStore.getState().turns.find((turn) => turn.id === id)?.reviewNote : undefined;
      if (note) toast.info(note);
    }
    const groups = getState().groups.map((group) => group.reviewId).filter((id) => chosen.some((item) => item.groups.includes(id)));
    for (const reviewId of groups) {
      const whole = !only || only.kind === 'rest';
      if (!await submit?.({ action, reviewId, ...(whole ? {} : { blockId: only.kind === 'settings' ? SETTINGS_CHANGE : only.id }) })) return;
    }
    // Decided here at once; the next read of the file's reviews says the same.
    const done = new Set(chosen);
    const rest = getState().items.filter((item) => !done.has(item));
    setState({
      items: rest,
      groups: getState().groups.flatMap((group) => {
        if (!groups.includes(group.reviewId)) return [group];
        if (!only || only.kind === 'rest') return [];
        const left = { ...group, changes: group.changes.filter((change) => change.id !== only.id), settings: group.settings && only.kind !== 'settings' };
        return left.changes.length > 0 || left.settings || left.truncated ? [left] : [];
      }),
      at: Math.min(getState().at, Math.max(0, rest.length - 1)),
    });
    if (only) jump(getState().items[getState().at]);
  } finally {
    setState({ busy: false });
  }
}

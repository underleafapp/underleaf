import { toast } from 'sonner';
import { create } from 'zustand';

import { jumpToBlock } from '@/features/block-jump/block-jump';
import { onOutsideChange } from '@/features/desktop-editor/apply-outside';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { openChanges } from '@/features/local-agent/turn-decisions';
import { SETTINGS_CHANGE } from '@/features/local-agent/turn-changes';
import { newestFirst, type Group, type GroupOriginals, type ReviewItem } from './review-items';

const PAGE_WAIT_MS = 2000;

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
}

/** The one review of what agents changed: the marks on the page and the bar that keeps or undoes them. */
export const useReviewStore = create<ReviewState>(() => ({ groups: [], originals: {}, items: [], at: 0, hidden: false, busy: false }));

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

/** Until the page shows the next change made to the file, or it is clear that none is coming. */
function nextOutsideChange(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { window.clearTimeout(timer); stop(); resolve(); };
    const stop = onOutsideChange(done);
    const timer = window.setTimeout(done, PAGE_WAIT_MS);
  });
}

/** Keeps or undoes one change, or all of them. The last to write goes first, so an undo unwinds in order. */
export async function decideChanges(undo: boolean, only?: ReviewItem): Promise<void> {
  const { items, submit, busy } = getState();
  if (busy) return;
  const chosen = only ? [only] : items;
  const action = undo ? 'review_undo' : 'review_accept';
  setState({ busy: true });
  try {
    const agent = useLocalAgentStore.getState();
    const groups = new Map<string, Group>();
    const turns = new Set<string>();
    let arrived: Promise<void> | undefined;
    for (const source of newestFirst(agent.turns, getState().groups)) {
      // A turn is taken back on the page and a group in the file, so each waits for the one before to show in both.
      await arrived;
      arrived = undefined;
      if ('turn' in source) {
        const { id } = source.turn;
        if (!chosen.some((item) => item.turns.includes(id))) continue;
        const previousNote = useLocalAgentStore.getState().turns.find((turn) => turn.id === id)?.reviewNote;
        if (!only) { if (undo) agent.undoTurn(id); else agent.acceptTurn(id); }
        else agent.decideChange(id, only.id, undo);
        turns.add(id);
        const note = undo ? useLocalAgentStore.getState().turns.find((turn) => turn.id === id)?.reviewNote : undefined;
        if (note && note !== previousNote) toast.info(note);
        if (undo) {
          const current = useLocalAgentStore.getState().turns.find((turn) => turn.id === id);
          if (current && openChanges(current).some((change) => !only || change === only.id)) break;
        }
        continue;
      }
      const { reviewId } = source.group;
      if (!chosen.some((item) => item.groups.includes(reviewId))) continue;
      const whole = !only || only.kind === 'rest';
      if (undo) arrived = nextOutsideChange();
      if (!await submit?.({ action, reviewId, ...(whole ? {} : { blockId: only.kind === 'settings' ? SETTINGS_CHANGE : only.id }) })) break;
      groups.set(reviewId, source.group);
    }
    const current = getState();
    // A new write to the same group can arrive while the decision is in flight.
    const decidedGroups = new Set([...groups.keys()]);
    const leftGroups = current.groups.flatMap((group) => {
      const decided = groups.get(group.reviewId);
      if (!decided) return [group];
      if (group.commits !== decided.commits || group.at !== decided.at) {
        decidedGroups.delete(group.reviewId);
        return [group];
      }
      if (!only || only.kind === 'rest') return [];
      const left = { ...group, changes: group.changes.filter((change) => change.id !== only.id), settings: group.settings && only.kind !== 'settings' };
      return left.changes.length > 0 || left.settings || left.truncated ? [left] : [];
    });
    const pendingTurns = new Map(useLocalAgentStore.getState().turns.map((turn) => [turn.id, new Set(openChanges(turn))]));
    const rest = current.items.flatMap((item) => {
      const leftTurns = item.turns.filter((id) => !turns.has(id) || pendingTurns.get(id)?.has(item.id));
      const leftSources = item.groups.filter((id) => !decidedGroups.has(id) || (only && only.kind !== 'rest' && item.id !== only.id));
      return leftTurns.length || leftSources.length ? [{ ...item, turns: leftTurns, groups: leftSources }] : [];
    });
    setState({
      items: rest,
      groups: leftGroups,
      at: Math.min(current.at, Math.max(0, rest.length - 1)),
    });
    if (only) jump(getState().items[getState().at]);
  } finally {
    setState({ busy: false });
  }
}

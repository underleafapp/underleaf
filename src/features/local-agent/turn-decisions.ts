import type { DocumentBridge } from './document-bridge';
import type { AgentTurn } from './local-agent-store';
import { planOrder, planUndo, runUndoOps, sameValue, SETTINGS_CHANGE, type BlockChange, type TurnReview } from './turn-changes';

/** The changes of a turn still waiting for a decision, by block id, and `SETTINGS_CHANGE` for its settings and moves. */
export function openChanges(turn: AgentTurn): string[] {
  if (turn.review !== 'pending') return [];
  const all = [...(turn.changes ?? []).map((change) => change.id), ...(turn.order || turn.settings ? [SETTINGS_CHANGE] : [])];
  return all.filter((id) => !turn.decided?.[id]);
}

/**
 * Keeps (`undo` false) or rolls back one change of a turn, or everything in it still open, and answers what that
 * leaves the turn as. Nothing when there was nothing to decide, or no document to roll back.
 */
export function decideTurn(turn: AgentTurn, only: string | undefined, undo: boolean, bridge: DocumentBridge | undefined): Pick<AgentTurn, 'decided' | 'review' | 'reviewNote'> | undefined {
  if (turn.review !== 'pending' || (undo && !bridge)) return undefined;
  const open = openChanges(turn).filter((change) => only === undefined || change === only);
  if (open.length === 0 && only !== undefined) return undefined;
  const kept = undo && bridge ? rollBack(bridge, turn, new Set(open)) : 0;
  const decided = { ...turn.decided };
  for (const change of open) decided[change] = undo ? 'undone' : 'kept';
  const verdicts = Object.values(decided);
  const review: TurnReview = openChanges({ ...turn, decided }).length > 0 ? 'pending'
    : verdicts.every((verdict) => verdict === 'kept') ? 'accepted'
      : kept > 0 || turn.reviewNote || verdicts.includes('kept') ? 'partly-undone' : 'undone';
  const note = kept > 0
    ? `${kept === 1 ? '1 block was' : `${kept} blocks were`} edited since, so ${kept === 1 ? 'it was' : 'they were'} left as is.`
    : turn.reviewNote;
  return { decided, review, ...(note ? { reviewNote: note } : {}) };
}

/** Rolls the named changes back on the page as it is now; answers how many had to stay. */
function rollBack(bridge: DocumentBridge, turn: AgentTurn, changes: ReadonlySet<string>): number {
  const current = bridge.read();
  const plan = planUndo(current, (turn.changes ?? []).filter((change) => changes.has(change.id)));
  const order = changes.has(SETTINGS_CHANGE) ? turn.order : undefined;
  const moves = planOrder(runUndoOps(current, plan.ops), order);
  if (plan.ops.length > 0 || moves.length > 0) bridge.apply([...plan.ops, ...moves]);
  let kept = plan.kept + (order && moves.length === 0 ? 1 : 0);
  if (changes.has(SETTINGS_CHANGE) && turn.settings && bridge.readSettings && bridge.applySettings) {
    // Settings go back only where they still are as the turn left them.
    const now = bridge.readSettings();
    const restored: Record<string, unknown> = {};
    for (const key of Object.keys(turn.settings.before)) {
      if (sameValue(now[key], turn.settings.after[key]) && !sameValue(turn.settings.before[key], turn.settings.after[key])) restored[key] = turn.settings.before[key];
      else if (!sameValue(now[key], turn.settings.after[key])) kept += 1;
    }
    if (Object.keys(restored).length > 0) bridge.applySettings(restored);
  }
  return kept;
}

/** How a quick edit from the selection ended: what it changed on the page, or why it did not. */
export type QuickEditResult = { changes: BlockChange[] } | { error: string } | { cancelled: true };

export function endQuickEdit(turn: AgentTurn, result: QuickEditResult): AgentTurn {
  const endedAt = Date.now();
  if ('error' in result) return { ...turn, status: 'failed', error: result.error, endedAt };
  if ('cancelled' in result) return { ...turn, status: 'cancelled', endedAt };
  return { ...turn, status: 'done', endedAt, ...(result.changes.length > 0 ? { changes: result.changes, review: 'pending' as const } : {}) };
}

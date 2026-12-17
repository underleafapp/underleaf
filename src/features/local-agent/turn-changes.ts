/** A top-level block of the document, as the editor holds it. */
export type BlockNode = { id?: string } & Record<string, unknown>;

/** What one agent turn did to one block. `before` and `after` are the whole block. */
export interface BlockChange {
  id: string;
  kind: 'added' | 'removed' | 'changed';
  before?: BlockNode;
  after?: BlockNode;
  /** The block that sat above it (in the document after the turn for an added block, before it otherwise). */
  prev?: string;
  /** Its position in that same document. */
  index: number;
}

/** Whether the person has dealt with the turn's changes yet. */
export type TurnReview = 'pending' | 'accepted' | 'undone' | 'partly-undone';

/** Past this many characters the blocks are not kept, and the turn can only be rolled back from History. */
export const MAX_CHANGE_CHARS = 400_000;

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    return a.length === other.length && a.every((item, index) => sameValue(item, other[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => key in right && sameValue(left[key], right[key]));
}

const idOf = (node: BlockNode): string | undefined => typeof node.id === 'string' ? node.id : undefined;

/** The blocks that differ between two documents, matched by id. Blocks without an id are not tracked. */
export function diffBlocks(before: readonly BlockNode[], after: readonly BlockNode[]): BlockChange[] {
  const out: BlockChange[] = [];
  const beforeById = new Map<string, BlockNode>();
  before.forEach((node) => { const id = idOf(node); if (id) beforeById.set(id, node); });
  const afterIds = new Set<string>();
  after.forEach((node, index) => {
    const id = idOf(node);
    if (!id) return;
    afterIds.add(id);
    const prev = index > 0 ? idOf(after[index - 1]!) : undefined;
    const old = beforeById.get(id);
    if (!old) out.push({ id, kind: 'added', after: node, ...(prev ? { prev } : {}), index });
    else if (!sameValue(old, node)) out.push({ id, kind: 'changed', before: old, after: node, index });
  });
  before.forEach((node, index) => {
    const id = idOf(node);
    if (!id || afterIds.has(id)) return;
    const prev = index > 0 ? idOf(before[index - 1]!) : undefined;
    out.push({ id, kind: 'removed', before: node, ...(prev ? { prev } : {}), index });
  });
  return out;
}

/** True when the changes are small enough to keep with the turn. */
export function keepable(changes: readonly BlockChange[]): boolean {
  return JSON.stringify(changes).length <= MAX_CHANGE_CHARS;
}

export type UndoOp =
  | { type: 'remove'; id: string }
  | { type: 'replace'; id: string; node: BlockNode }
  | { type: 'insert'; node: BlockNode; afterId?: string; index: number }
  | { type: 'move'; id: string; index: number };

/** The order of the blocks a turn moved, by id, before and after it. */
export interface OrderChange { before: string[]; after: string[] }

/** The document's title and settings, before and after a turn changed them. */
export interface SettingsChange { before: Record<string, unknown>; after: Record<string, unknown> }

/**
 * What a turn did, from the changes made outside the editor while it ran (the agent's writes), never from
 * what the person typed meanwhile: for each block, how it was before the first write that touched it and
 * after the last one; the block order; and the title and settings.
 */
export class OutsideRecorder {
  private first = new Map<string, { node: BlockNode | null; prev?: string; index: number }>();
  private last = new Map<string, { node: BlockNode | null; prev?: string; index: number }>();
  private orderBefore?: string[];
  private orderAfter?: string[];
  private metaBefore?: Record<string, unknown>;
  private metaAfter?: Record<string, unknown>;

  add(before: readonly BlockNode[], after: readonly BlockNode[], metaBefore: Record<string, unknown>, metaAfter: Record<string, unknown>): void {
    const ids = (blocks: readonly BlockNode[]) => blocks.map(idOf).filter((id): id is string => Boolean(id));
    this.orderBefore ??= ids(before);
    this.orderAfter = ids(after);
    this.metaBefore ??= metaBefore;
    this.metaAfter = metaAfter;
    const place = (blocks: readonly BlockNode[]) => {
      const out = new Map<string, { node: BlockNode; prev?: string; index: number }>();
      blocks.forEach((node, index) => {
        const id = idOf(node);
        const prev = index > 0 ? idOf(blocks[index - 1]!) : undefined;
        if (id) out.set(id, { node, ...(prev ? { prev } : {}), index });
      });
      return out;
    };
    const was = place(before);
    const now = place(after);
    for (const change of diffBlocks(before, after)) {
      if (!this.first.has(change.id)) {
        const old = was.get(change.id);
        this.first.set(change.id, old ?? { node: null, index: change.index });
      }
      const fresh = now.get(change.id);
      this.last.set(change.id, fresh ?? { node: null, ...(was.get(change.id)?.prev ? { prev: was.get(change.id)!.prev } : {}), index: change.index });
    }
  }

  changes(): BlockChange[] {
    const out: BlockChange[] = [];
    for (const [id, first] of this.first) {
      const last = this.last.get(id);
      if (!last) continue;
      if (!first.node && last.node) out.push({ id, kind: 'added', after: last.node, ...(last.prev ? { prev: last.prev } : {}), index: last.index });
      else if (first.node && !last.node) out.push({ id, kind: 'removed', before: first.node, ...(first.prev ? { prev: first.prev } : {}), index: first.index });
      else if (first.node && last.node && !sameValue(first.node, last.node)) out.push({ id, kind: 'changed', before: first.node, after: last.node, index: last.index });
    }
    return out;
  }

  order(): OrderChange | undefined {
    if (!this.orderBefore || !this.orderAfter) return undefined;
    const after = new Set(this.orderAfter);
    const before = new Set(this.orderBefore);
    const common = (list: string[], other: Set<string>) => list.filter((id) => other.has(id));
    const was = common(this.orderBefore, after);
    const now = common(this.orderAfter, before);
    return was.some((id, index) => now[index] !== id) ? { before: was, after: now } : undefined;
  }

  settings(): SettingsChange | undefined {
    if (!this.metaBefore || !this.metaAfter || sameValue(this.metaBefore, this.metaAfter)) return undefined;
    return { before: this.metaBefore, after: this.metaAfter };
  }
}

/**
 * Moves that put back the order a turn changed, when the blocks it moved are still in the order it left them
 * (the person hasn't reordered them since). Blocks the turn didn't know keep their places.
 */
export function planOrder(current: readonly BlockNode[], order: OrderChange | undefined): UndoOp[] {
  if (!order) return [];
  const known = new Set(order.before);
  const ids = current.map(idOf);
  const now = ids.filter((id): id is string => Boolean(id) && known.has(id!));
  const after = order.after.filter((id) => now.includes(id));
  if (now.length !== after.length || now.some((id, index) => id !== after[index])) return [];
  const rank = new Map(order.before.map((id, index) => [id, index]));
  const sorted = [...now].sort((a, b) => rank.get(a)! - rank.get(b)!);
  const slots = ids.flatMap((id, index) => id && known.has(id) ? [index] : []);
  const target = [...ids];
  slots.forEach((slot, n) => { target[slot] = sorted[n]; });
  const ops: UndoOp[] = [];
  const working = [...ids];
  target.forEach((id, index) => {
    if (!id || working[index] === id) return;
    const from = working.indexOf(id);
    if (from < 0) return;
    working.splice(index, 0, ...working.splice(from, 1));
    ops.push({ type: 'move', id, index });
  });
  return ops;
}

export interface UndoPlan {
  ops: UndoOp[];
  /** Blocks put back as they were. */
  reverted: number;
  /** Blocks edited since the turn, left as they are. */
  kept: number;
}

/**
 * How to roll the turn back on the document as it is now. A block is only
 * touched when it still looks as the turn left it; one the person (or a
 * later turn) has changed since stays as it is.
 */
export function planUndo(current: readonly BlockNode[], changes: readonly BlockChange[]): UndoPlan {
  const byId = new Map<string, BlockNode>();
  current.forEach((node) => { const id = idOf(node); if (id) byId.set(id, node); });
  const ops: UndoOp[] = [];
  let reverted = 0;
  let kept = 0;
  for (const change of changes) {
    const now = byId.get(change.id);
    if (change.kind === 'added') {
      if (!now) continue;
      if (change.after && sameValue(now, change.after)) { ops.push({ type: 'remove', id: change.id }); reverted += 1; } else kept += 1;
    } else if (change.kind === 'changed') {
      if (now && change.after && change.before && sameValue(now, change.after)) { ops.push({ type: 'replace', id: change.id, node: change.before }); reverted += 1; } else kept += 1;
    } else if (change.before && !now) {
      ops.push({ type: 'insert', node: change.before, ...(change.prev ? { afterId: change.prev } : {}), index: change.index });
      reverted += 1;
    }
  }
  return { ops, reverted, kept };
}

/** Applies a plan to a list of blocks (the editor does the same with its own transforms). */
export function runUndoOps(blocks: readonly BlockNode[], ops: readonly UndoOp[]): BlockNode[] {
  const next = [...blocks];
  for (const op of ops) {
    if (op.type === 'insert') {
      const anchor = op.afterId ? next.findIndex((node) => idOf(node) === op.afterId) : -1;
      next.splice(anchor >= 0 ? anchor + 1 : Math.min(op.index, next.length), 0, op.node);
      continue;
    }
    const at = next.findIndex((node) => idOf(node) === op.id);
    if (at < 0) continue;
    if (op.type === 'move') { next.splice(op.index, 0, ...next.splice(at, 1)); continue; }
    if (op.type === 'remove') next.splice(at, 1);
    else next[at] = op.node;
  }
  return next;
}

export function reviewAfterUndo(plan: UndoPlan): TurnReview {
  return plan.kept > 0 ? 'partly-undone' : 'undone';
}

/** "3 blocks", "1 block". */
export function blockCount(count: number): string {
  return count === 1 ? '1 block' : `${count} blocks`;
}

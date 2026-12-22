import type { AgentTurn } from '@/features/local-agent/local-agent-store';
import { openChanges } from '@/features/local-agent/turn-decisions';
import { sameValue, SETTINGS_CHANGE, type BlockNode } from '@/features/local-agent/turn-changes';

/** One request of an agent working on the file from another app, as the engine keeps it. */
export interface Group {
  reviewId: string;
  label: string;
  commits?: number;
  /** When it last wrote, in milliseconds. */
  at?: number;
  latest?: string[];
  changes: { id: string; before?: string; after?: string }[];
  settings?: boolean;
  truncated?: boolean;
}

/** Each block a group changed, as it was before; null for one it added. */
export type GroupOriginals = Record<string, { before: BlockNode | null; prev?: string | null }>;

/** One thing to keep or undo: a block, the document's settings, or the rest of a very large change. */
export interface ReviewItem {
  id: string;
  kind: 'block' | 'settings' | 'rest';
  /** The block before any of the changes (null for a new one). Undefined until it is known. */
  before?: BlockNode | null;
  /** The block that sat above a removed one. */
  prev?: string;
  turns: string[];
  groups: string[];
}

/** The chat's turns and other agents' groups together, the last to write first: the order an undo takes them back in. */
export function newestFirst(turns: readonly AgentTurn[], groups: readonly Group[]): ({ turn: AgentTurn } | { group: Group })[] {
  const sources = [
    ...groups.map((group) => ({ group, at: group.at ?? 0 })),
    ...[...turns].reverse().map((turn) => ({ turn, at: turn.endedAt ?? turn.startedAt ?? 0 })),
  ];
  return sources.sort((a, b) => b.at - a.at);
}

/** Everything still waiting for a decision, once each, in the order it stands on the page. */
export function reviewItems(blocks: readonly BlockNode[], turns: readonly AgentTurn[], groups: readonly Group[], originals: Readonly<Record<string, GroupOriginals>>): ReviewItem[] {
  const items = new Map<string, ReviewItem>();
  const settings: ReviewItem = { id: SETTINGS_CHANGE, kind: 'settings', turns: [], groups: [] };
  const rest: ReviewItem[] = [];
  const note = (id: string, source: { turn?: string; group?: string }, was: Pick<ReviewItem, 'before' | 'prev'>) => {
    const item = items.get(id) ?? { id, kind: 'block' as const, ...was, turns: [], groups: [] };
    if (source.turn) item.turns.push(source.turn);
    if (source.group && !item.groups.includes(source.group)) item.groups.push(source.group);
    items.set(id, item);
  };
  // Oldest first: what a block was before all of them comes from the first to change it.
  for (const source of newestFirst(turns, groups).reverse()) {
    if ('turn' in source) {
      const { turn } = source;
      const open = new Set(openChanges(turn));
      for (const change of turn.changes ?? []) {
        if (open.has(change.id)) note(change.id, { turn: turn.id }, { before: change.before ?? null, ...(change.prev ? { prev: change.prev } : {}) });
      }
      if (open.has(SETTINGS_CHANGE)) settings.turns.push(turn.id);
      continue;
    }
    const { group } = source;
    for (const { id } of group.changes) {
      const was = originals[group.reviewId]?.[id];
      if (id) note(id, { group: group.reviewId }, was ? { before: was.before, ...(was.prev ? { prev: was.prev } : {}) } : {});
    }
    if (group.settings) settings.groups.push(group.reviewId);
    if (group.truncated) rest.push({ id: `rest:${group.reviewId}`, kind: 'rest', turns: [], groups: [group.reviewId] });
  }
  const place = new Map(blocks.map((node, index) => [node.id, { node, index }]));
  const spot = (item: ReviewItem) => place.get(item.id)?.index ?? (item.prev && place.has(item.prev) ? place.get(item.prev)!.index + 0.5 : -0.5);
  const listed = [...items.values()].filter((item) => {
    const now = place.get(item.id)?.node;
    // Back as it was already (undone by hand, or added and removed again): nothing left to decide.
    if (item.before === null) return Boolean(now);
    return !(now && item.before && sameValue(now, item.before));
  });
  listed.sort((a, b) => spot(a) - spot(b));
  if (settings.turns.length + settings.groups.length > 0) listed.push(settings);
  return [...listed, ...rest];
}

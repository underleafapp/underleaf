import { expect, it } from 'vitest';

import type { AgentTurn } from '@/features/local-agent/local-agent-store';
import { newestFirst, reviewItems, type Group } from './review-items';

const p = (id: string, text: string) => ({ id, type: 'p', children: [{ text }] });
const turn = (over: Partial<AgentTurn>): AgentTurn => ({ id: 't', agent: 'claude', prompt: '', items: [], status: 'done', review: 'pending', ...over });

it('lists each changed block once, in page order, from the chat and from other agents', () => {
  const now = [p('a', 'A2'), p('b', 'B3'), p('c', 'new')];
  const turns = [turn({ changes: [
    { id: 'c', kind: 'added', after: p('c', 'new'), prev: 'b', index: 2 },
    { id: 'b', kind: 'changed', before: p('b', 'B'), after: p('b', 'B2'), index: 1 },
    { id: 'x', kind: 'removed', before: p('x', 'gone'), prev: 'a', index: 1 },
  ], settings: { before: {}, after: { title: 'T' } } })];
  const groups: Group[] = [
    { reviewId: 'new', label: '', changes: [{ id: 'b' }] },
    { reviewId: 'old', label: '', changes: [{ id: 'a' }, { id: 'a' }], settings: true, truncated: true },
  ];
  const items = reviewItems(now, turns, groups, { old: { a: { before: p('a', 'A') } }, new: { b: { before: p('b', 'B2') } } });
  expect(items.map((item) => item.id)).toEqual(['a', 'x', 'b', 'c', '@settings', 'rest:old']);
  expect(items[2]).toMatchObject({ before: p('b', 'B'), turns: ['t'], groups: ['new'] });
  expect(items[4]).toMatchObject({ turns: ['t'], groups: ['old'] });
});

it('leaves out what is decided, or back as it was', () => {
  const changes = [
    { id: 'a', kind: 'changed' as const, before: p('a', 'A'), after: p('a', 'A2'), index: 0 },
    { id: 'b', kind: 'changed' as const, before: p('b', 'B'), after: p('b', 'B2'), index: 1 },
    { id: 'c', kind: 'added' as const, after: p('c', 'C'), index: 2 },
  ];
  expect(reviewItems([p('a', 'A'), p('b', 'B2')], [turn({ changes, decided: { b: 'kept' } })], [], {})).toEqual([]);
  expect(reviewItems([p('a', 'A2')], [turn({ changes, review: 'accepted' })], [], {})).toEqual([]);
});

it('takes the chat and other agents in the order they wrote', () => {
  const chat = (endedAt: number) => turn({ endedAt, changes: [{ id: 'a', kind: 'changed', before: p('a', endedAt > 5 ? 'B' : 'A'), after: p('a', endedAt > 5 ? 'C' : 'B'), index: 0 }] });
  const other: Group = { reviewId: 'g', label: '', at: 5, changes: [{ id: 'a' }] };
  const names = (turns: AgentTurn[]) => newestFirst(turns, [other]).map((source) => 'turn' in source ? 'chat' : 'other');
  expect(names([chat(1)])).toEqual(['other', 'chat']);
  expect(names([chat(9)])).toEqual(['chat', 'other']);
  const now = [p('a', 'C')];
  expect(reviewItems(now, [chat(1)], [other], { g: { a: { before: p('a', 'B') } } })[0].before).toEqual(p('a', 'A'));
  expect(reviewItems(now, [chat(9)], [other], { g: { a: { before: p('a', 'A') } } })[0].before).toEqual(p('a', 'A'));
});

import { afterEach, expect, it } from 'vitest';

import { setDocumentBridge } from '@/features/local-agent/document-bridge';
import { useLocalAgentStore, type AgentTurn } from '@/features/local-agent/local-agent-store';
import { runUndoOps, type BlockNode } from '@/features/local-agent/turn-changes';
import { decideChanges, setReviewItems, useReviewStore } from './review-store';
import { reviewItems, type Group } from './review-items';

const p = (text: string): BlockNode => ({ id: 'a', type: 'p', children: [{ text }] });

afterEach(() => {
  setDocumentBridge(undefined);
  useLocalAgentStore.setState({ turns: [] });
  useReviewStore.setState({ groups: [], originals: {}, items: [], submit: undefined, busy: false });
});

/** Chipi and an agent in another app wrote the same block one after the other; Undo All goes back past both. */
it.each(['chat first', 'other first'])('undoes changes to one block back to the start, %s', async (order) => {
  const chatFirst = order === 'chat first';
  let page = [p('C')];
  setDocumentBridge({ read: () => page, apply: (ops) => { page = runUndoOps(page, ops); } });
  const turn: AgentTurn = { id: 't', agent: 'claude', prompt: '', items: [], status: 'done', review: 'pending', endedAt: chatFirst ? 1 : 9,
    changes: [{ id: 'a', kind: 'changed', before: p(chatFirst ? 'A' : 'B'), after: p(chatFirst ? 'B' : 'C'), index: 0 }] };
  const groups: Group[] = [{ reviewId: 'g', at: 5, changes: [{ id: 'a' }] }];
  const [from, to] = chatFirst ? ['C', 'B'] : ['B', 'A'];
  const originals = { g: { a: { before: p(to) } } };
  useLocalAgentStore.setState({ turns: [turn] });
  useReviewStore.setState({ groups, originals, submit: async () => {
    if ((page[0].children as { text: string }[])[0].text === from) page = [p(to)];
    return true;
  } });
  setReviewItems(reviewItems(page, [turn], groups, originals));
  await decideChanges(true);
  expect(page).toEqual([p('A')]);
  expect(useReviewStore.getState().items).toEqual([]);
});

it('keeps the undecided source when a later review request fails', async () => {
  const groups: Group[] = [
    { reviewId: 'older', at: 1, changes: [{ id: 'a' }] },
    { reviewId: 'newer', at: 2, changes: [{ id: 'a' }] },
  ];
  useReviewStore.setState({ groups, submit: async ({ reviewId }) => reviewId === 'newer' });
  setReviewItems(reviewItems([p('edited')], [], groups, {}));

  await decideChanges(false);

  expect(useReviewStore.getState().groups).toEqual([groups[0]]);
  expect(useReviewStore.getState().items).toMatchObject([{ id: 'a', groups: ['older'] }]);
});

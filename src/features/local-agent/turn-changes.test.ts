import { describe, expect, it } from 'vitest';

import { diffBlocks, OutsideRecorder, planUndo, runUndoOps, type BlockNode } from './turn-changes';

const p = (id: string, text: string): BlockNode => ({ id, type: 'p', children: [{ text }] });

describe('turn changes', () => {
  const before = [p('a', 'one'), p('b', 'two'), p('c', 'three')];
  const after = [p('a', 'one'), p('b', 'two!'), p('n', 'new'), p('c', 'three')];

  it('finds added, changed and removed blocks', () => {
    const changes = diffBlocks(before, [p('a', 'one'), p('b', 'TWO'), p('n', 'new')]);
    expect(changes.map((c) => [c.id, c.kind])).toEqual([['b', 'changed'], ['n', 'added'], ['c', 'removed']]);
  });

  it('undoes a turn back to the original', () => {
    const plan = planUndo(after, diffBlocks(before, after));
    expect(plan).toMatchObject({ reverted: 2, kept: 0 });
    expect(runUndoOps(after, plan.ops)).toEqual(before);
  });

  it('puts a removed block back after its neighbour', () => {
    const gone = [p('a', 'one'), p('c', 'three')];
    const plan = planUndo(gone, diffBlocks(before, gone));
    expect(runUndoOps(gone, plan.ops)).toEqual(before);
  });

  it('leaves blocks edited since the turn', () => {
    const changes = diffBlocks(before, after);
    const later = after.map((node) => node.id === 'b' ? p('b', 'two, edited by hand') : node);
    const plan = planUndo(later, changes);
    expect(plan).toMatchObject({ reverted: 1, kept: 1 });
    expect(runUndoOps(later, plan.ops).map((n) => n.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps words the person typed into a block between two of the agent\'s writes', () => {
    const recorder = new OutsideRecorder();
    // The agent puts a word at the front; the person types at the end; the agent adds a sentence.
    recorder.add([p('a', 'Para A.')], [p('a', 'AGENT Para A.')], {}, {});
    recorder.add([p('a', 'AGENT Para A. typed')], [p('a', 'AGENT Para A. typed More from the agent.')], {}, {});
    const now = [p('a', 'AGENT Para A. typed More from the agent. and after')];
    const plan = planUndo(now, recorder.changes());
    expect(plan).toMatchObject({ reverted: 1, kept: 0 });
    expect(runUndoOps(now, plan.ops)).toEqual([p('a', 'Para A. typed and after')]);
  });

  it('still undoes a block nobody else touched', () => {
    const recorder = new OutsideRecorder();
    recorder.add([p('a', 'one')], [p('a', 'one two')], {}, {});
    recorder.add([p('a', 'one two')], [p('a', 'zero one two')], {}, {});
    const now = [p('a', 'zero one two')];
    expect(runUndoOps(now, planUndo(now, recorder.changes()).ops)).toEqual([p('a', 'one')]);
  });
});

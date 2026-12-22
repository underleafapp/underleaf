import { describe, expect, it } from 'vitest';

import { markBlock, phraseDiff, removedText } from './change-marks';

const p = (...children: unknown[]) => ({ id: 'a', type: 'p', children });

describe('phraseDiff', () => {
  it('joins changes a space apart into one phrase', () => {
    expect(phraseDiff('shows that a longer look', 'shows that looking longer')).toEqual([
      'shows that ', { removed: 'a longer look', added: 'looking longer' },
    ]);
  });
});

describe('markBlock', () => {
  it('marks added words and hangs removed ones on the word after them', () => {
    const marks = markBlock(p({ text: 'The study shows a longer look.' }), p({ text: 'The study shows gains.' }));
    expect(marks).toEqual({ text: [
      { path: [0], start: 16, end: 17, added: true, removedBefore: 'a longer look' },
      { path: [0], start: 17, end: 21, added: true },
    ] });
  });

  it('hangs words removed at the end on the last character left', () => {
    const marks = markBlock(p({ text: 'One two three' }), p({ text: 'One two' }));
    expect(marks.text).toEqual([{ path: [0], start: 6, end: 7, removedAfter: ' three' }]);
  });

  it('keeps each cell of a table to itself', () => {
    const table = (cell: string) => ({ id: 't', type: 'table', children: [{ type: 'tr', children: [
      { type: 'td', children: [{ type: 'p', children: [{ text: cell }] }] },
      { type: 'td', children: [{ type: 'p', children: [{ text: 'same' }] }] },
    ] }] });
    expect(markBlock(table('7'), table('9')).text).toEqual([{ path: [0, 0, 0, 0], start: 0, end: 1, added: true, removedBefore: '7' }]);
  });

  it('marks the whole block when it is new or its words are the same', () => {
    expect(markBlock(null, p({ text: 'x' })).whole).toBe('added');
    expect(markBlock(p({ text: 'x' }), { ...p({ text: 'x' }), align: 'center' })).toEqual({ text: [], whole: 'changed' });
    expect(markBlock(p({ text: 'gone' }), p({ text: '' }))).toEqual({ text: [], whole: 'changed' });
  });
});

it('reads a removed block one line per paragraph', () => {
  expect(removedText({ id: 'c', type: 'callout', children: [p({ text: 'One' }), p({ text: 'Two' })] })).toBe('One\nTwo');
});

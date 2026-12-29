import { describe, expect, it } from 'vitest';
import { textToStrokes } from './drawing-text-tool';

describe('textToStrokes', () => {
  it('places text at the same board coordinate after doubling the height', () => {
    expect(textToStrokes('Hi', [0.1, 0.25], 3, '#111111', [], 1200))
      .toEqual(textToStrokes('Hi', [0.1, 0.5], 3, '#111111', []));
  });

  it('spells the text as plain strokes with ids that follow the existing ones', () => {
    const strokes = textToStrokes('Hi', [0.1, 0.2], 3, '#111111', [{ id: 4 }, { id: 9 }]);
    expect(strokes.length).toBeGreaterThan(0);
    expect(strokes.every((stroke) => !('shapeId' in stroke))).toBe(true);
    expect(strokes.map((stroke) => stroke.id)).toEqual(strokes.map((_, index) => 10 + index));
    expect(strokes[0]).toMatchObject({ color: '#111111', pen: 'fineliner' });
  });

  it('writes nothing for blank text', () => {
    expect(textToStrokes('  ', [0, 0], 3, '#000', [])).toEqual([]);
  });
});

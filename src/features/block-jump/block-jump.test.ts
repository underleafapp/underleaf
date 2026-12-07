import { afterEach, describe, expect, it, vi } from 'vitest';
import { citedBlockId, hasBlock, jumpToBlock } from './block-jump';

afterEach(() => { document.body.innerHTML = ''; });

describe('block jump', () => {
  it('reads block citations only', () => {
    expect(citedBlockId('#block-b12')).toBe('b12');
    expect(citedBlockId('#block-a%20b')).toBe('a b');
    expect(citedBlockId('https://example.com')).toBeUndefined();
    expect(citedBlockId(undefined)).toBeUndefined();
  });

  it('finds ids at any depth', () => {
    const doc = [{ type: 'p', id: 'a', children: [{ text: '' }] }, { type: 'table', id: 't', children: [{ type: 'tr', id: 'r', children: [{ text: '' }] }] }];
    expect(hasBlock(doc, 'r')).toBe(true);
    expect(hasBlock(doc, 'zzz')).toBe(false);
  });

  it('scrolls to the block and flashes it', () => {
    document.body.innerHTML = '<div data-block-id="b1"></div>';
    const block = document.querySelector<HTMLElement>('[data-block-id]')!;
    block.scrollIntoView = vi.fn();
    expect(jumpToBlock('b1')).toBe(true);
    expect(block.scrollIntoView).toHaveBeenCalled();
    expect(block.classList.contains('ul-block-flash')).toBe(true);
    expect(jumpToBlock('missing')).toBe(false);
  });
});

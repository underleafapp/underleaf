import { describe, expect, it } from 'vitest';
import { createPlateEditor, createPlatePlugin } from 'platejs/react';
import type { TElement } from 'platejs';
import { CiteTriggerPlugin } from '@/editor/features/references/interactive';
import { findCitesOf, insertCite, openReferencePicker, REFERENCE_INPUT, renameCiteKey } from './reference-transforms';

const inline = (key: string) => createPlatePlugin({ key, node: { isElement: true, isInline: true, isVoid: true } });
const make = () => createPlateEditor({
  plugins: [inline('ref'), inline('cite'), inline(REFERENCE_INPUT), CiteTriggerPlugin],
  value: [{ id: 'p1', type: 'p', children: [{ text: 'Hello' }] }] as never,
});
const types = (editor: ReturnType<typeof make>) => (editor.children[0].children as TElement[]).map((n) => n.type ?? 'text');

describe('undo', () => {
  it('undo after insertion does not resurrect the picker', async () => {
    const editor = make();
    editor.tf.select({ path: [0, 0], offset: 5 });
    openReferencePicker(editor, 'cite');
    await Promise.resolve(); await new Promise((r) => setTimeout(r, 0));
    const input = (editor.children[0].children as TElement[]).find((n) => n.type === REFERENCE_INPUT)!;
    await new Promise((r) => setTimeout(r, 0));
    insertCite(editor, input, { keys: ['a'] });
    expect(types(editor)).toContain('cite');
    editor.undo();
    expect(types(editor)).not.toContain(REFERENCE_INPUT);
    expect(types(editor)).not.toContain('cite');
  });
});

describe('[@ trigger contexts', () => {
  const run = (value: unknown[], at: { path: number[]; offset: number }) => {
    const editor = createPlateEditor({ plugins: [inline('ref'), inline('cite'), inline(REFERENCE_INPUT), CiteTriggerPlugin, createPlatePlugin({ key: 'code_block', node: { isElement: true } }), createPlatePlugin({ key: 'a', node: { isElement: true, isInline: true } })], value: value as never });
    editor.tf.select(at);
    editor.tf.insertText('@');
    return JSON.stringify(editor.children);
  };
  it('code block', () => {
    const out = run([{ id: '1', type: 'code_block', children: [{ type: 'code_line', children: [{ text: 'a[' }] }] }], { path: [0, 0, 0], offset: 2 });
    expect(out).not.toContain(REFERENCE_INPUT);
  });
  it('inline code mark', () => {
    const out = run([{ id: '1', type: 'p', children: [{ text: 'a[', code: true }] }], { path: [0, 0], offset: 2 });
    expect(out).not.toContain(REFERENCE_INPUT);
  });
  it('link', () => {
    const out = run([{ id: '1', type: 'p', children: [{ text: '' }, { type: 'a', url: 'http://x', children: [{ text: 'a[' }] }, { text: '' }] }], { path: [0, 1, 0], offset: 2 });
    expect(out).not.toContain(REFERENCE_INPUT);
  });
});

describe('renameCiteKey', () => {
  it('rewrites citations at any depth in one undo step', async () => {
    const cite = (keys: string[]) => ({ type: 'cite', keys, children: [{ text: '' }] });
    const editor = createPlateEditor({
      plugins: [inline('ref'), inline('cite'), inline(REFERENCE_INPUT),
        createPlatePlugin({ key: 'table', node: { isElement: true } }), createPlatePlugin({ key: 'tr', node: { isElement: true } }), createPlatePlugin({ key: 'td', node: { isElement: true } })],
      value: [
        { id: 'p', type: 'p', children: [{ text: 'a' }, cite(['old', 'new']), { text: '' }] },
        { id: 't', type: 'table', children: [{ type: 'tr', children: [{ type: 'td', children: [{ type: 'p', children: [{ text: '' }, cite(['old']), { text: '' }] }] }] }] },
        { id: 'q', type: 'p', children: [{ text: '' }, cite(['other']), { text: '' }] },
      ] as never,
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(findCitesOf(editor.children, 'old')).toHaveLength(2);
    expect(renameCiteKey(editor, 'old', 'new', () => undefined)).toBe(2);
    const keys = JSON.stringify(editor.children);
    expect(keys).not.toContain('"old"');
    expect(findCitesOf(editor.children, 'new').map((hit) => hit.keys)).toEqual([['new'], ['new']]);
    expect(findCitesOf(editor.children, 'other')).toHaveLength(1);
    editor.undo();
    expect(findCitesOf(editor.children, 'old')).toHaveLength(2);
  });
});

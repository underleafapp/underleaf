import { describe, expect, it } from 'vitest';
import { createPlateEditor } from 'platejs/react';
import type { TElement } from 'platejs';
import { CiteTriggerPlugin } from '@/editor/features/references/interactive';
import { createPlatePlugin } from 'platejs/react';
import { cancelReferencePicker, insertCite, insertRef, openReferencePicker, REFERENCE_INPUT } from './reference-transforms';

const inline = (key: string) => createPlatePlugin({ key, node: { isElement: true, isInline: true, isVoid: true } });
const editorWith = (children: TElement[], selectAt?: { path: number[]; offset: number }) => {
  const editor = createPlateEditor({
    plugins: [inline('ref'), inline('cite'), inline(REFERENCE_INPUT), CiteTriggerPlugin],
    value: children as never,
  });
  if (selectAt) editor.tf.select({ path: selectAt.path, offset: selectAt.offset });
  return editor;
};
const para = (...children: unknown[]) => ({ id: 'p1', type: 'p', children }) as TElement;
const input = (extra: Record<string, unknown> = {}) => ({ type: REFERENCE_INPUT, mode: 'cite', children: [{ text: '' }], ...extra });
const find = (editor: ReturnType<typeof editorWith>, type: string) => (editor.children[0].children as TElement[]).find((node) => node.type === type);

describe('reference picker transforms', () => {
  it('opens a picker at the cursor for each mode', () => {
    const editor = editorWith([para({ text: 'Hello' })], { path: [0, 0], offset: 5 });
    openReferencePicker(editor, 'ref');
    expect(find(editor, REFERENCE_INPUT)).toMatchObject({ mode: 'ref' });
  });

  it('replaces the picker with a ref, or a number-only ref', () => {
    const editor = editorWith([para({ text: 'See ' }, input({ mode: 'ref' }), { text: '' })]);
    insertRef(editor, find(editor, REFERENCE_INPUT)!, 'fig-1', true);
    expect(find(editor, REFERENCE_INPUT)).toBeUndefined();
    expect(find(editor, 'ref')).toMatchObject({ target: 'fig-1', form: 'number' });
    expect(find(editor, 'ref')).not.toHaveProperty('id');
  });

  it('inserts a full ref without a form attribute', () => {
    const editor = editorWith([para({ text: 'See ' }, input({ mode: 'ref' }), { text: '' })]);
    insertRef(editor, find(editor, REFERENCE_INPUT)!, 'eq-1');
    expect(find(editor, 'ref')).toEqual({ type: 'ref', target: 'eq-1', children: [{ text: '' }] });
  });

  it('inserts a citation with locator and prose form, and drops the typed [', () => {
    const editor = editorWith([para({ text: 'As shown [' }, input({ trigger: '@' }), { text: ' next' })]);
    insertCite(editor, find(editor, REFERENCE_INPUT)!, { keys: ['a', 'b'], locator: ' p. 4 ', prose: true });
    expect(find(editor, 'cite')).toEqual({ type: 'cite', keys: ['a', 'b'], locator: 'p. 4', form: 'prose', children: [{ text: '' }] });
    expect(editor.api.string([0])).toBe('As shown  next');
  });

  it('keeps a [ that was not part of a [@ trigger', () => {
    const editor = editorWith([para({ text: 'x [' }, input(), { text: '' })]);
    insertCite(editor, find(editor, REFERENCE_INPUT)!, { keys: ['a'] });
    expect(editor.api.string([0])).toBe('x [');
  });

  it('restores the typed trigger text on cancel, and nothing for a slash command', () => {
    const typed = editorWith([para({ text: 'x [' }, input({ trigger: '@' }), { text: '' })]);
    cancelReferencePicker(typed, find(typed, REFERENCE_INPUT)!, 'smi', true);
    expect(find(typed, REFERENCE_INPUT)).toBeUndefined();
    expect(typed.api.string([0])).toBe('x [@smi');

    const slash = editorWith([para({ text: 'x ' }, input(), { text: '' })]);
    cancelReferencePicker(slash, find(slash, REFERENCE_INPUT)!, 'zzz', true);
    expect(slash.api.string([0])).toBe('x ');
  });

  it('opens the citation picker when @ follows [', () => {
    const editor = editorWith([para({ text: 'See [' })], { path: [0, 0], offset: 5 });
    editor.tf.insertText('@');
    expect(find(editor, REFERENCE_INPUT)).toMatchObject({ mode: 'cite', trigger: '@' });
  });

  it('does not open it for a bare @', () => {
    const editor = editorWith([para({ text: 'mail me ' })], { path: [0, 0], offset: 8 });
    editor.tf.insertText('@');
    expect(find(editor, REFERENCE_INPUT)).toBeUndefined();
    expect(editor.api.string([0])).toBe('mail me @');
  });
});

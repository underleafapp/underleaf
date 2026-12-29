import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBufferedSource } from './use-buffered-source';

const editor = vi.hoisted(() => ({
  api: { findPath: vi.fn((_node: unknown) => [1]), node: vi.fn<() => unknown[] | undefined>() },
  tf: { setNodes: vi.fn() },
}));
vi.mock('platejs/react', () => ({ useEditorRef: () => editor, useReadOnly: () => false }));

function mount() {
  vi.useFakeTimers();
  editor.api.node.mockImplementation(() => [editor.api.findPath.mock.lastCall?.[0]]);
  return renderHook((source) => useBufferedSource({ type: 'terminal', source, children: [{ text: '' }] }, source, 250),
    { initialProps: 'original' });
}

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it.each(['deleted', 'replaced'])('drops a draft if the original node is %s', (operation) => {
  const view = mount();
  act(() => view.result.current.update('draft'));
  editor.api.node.mockReturnValue(operation === 'deleted' ? undefined : [{ type: 'terminal', source: 'other' }]);
  view.unmount();
  expect(editor.tf.setNodes).not.toHaveBeenCalled();
});

it('cancels pending typing when the editor supplies an outside change', () => {
  const view = mount();
  act(() => view.result.current.update('draft'));
  view.rerender('external');
  expect(view.result.current.value).toBe('external');
  act(() => vi.advanceTimersByTime(500));
  view.unmount();
  expect(editor.tf.setNodes).not.toHaveBeenCalled();
});

it('survives unrelated node updates and flushes once on navigation', () => {
  const view = mount();
  act(() => view.result.current.update('draft'));
  view.rerender('original');
  expect(editor.tf.setNodes).not.toHaveBeenCalled();
  view.unmount();
  vi.advanceTimersByTime(500);
  expect(editor.tf.setNodes).toHaveBeenCalledExactlyOnceWith({ source: 'draft' }, { at: [1] });
});

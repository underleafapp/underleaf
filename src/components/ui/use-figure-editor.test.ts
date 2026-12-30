import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useFigureEditor } from './use-figure-editor';

const state = vi.hoisted(() => ({ running: false, readOnly: false }));
const editor = vi.hoisted(() => ({
  api: { findPath: vi.fn<() => number[] | undefined>(() => [1]), node: vi.fn(() => [plot]) },
  tf: { setNodes: vi.fn(), unsetNodes: vi.fn(), withoutNormalizing: (run: () => void) => run() },
}));
vi.mock('platejs/react', () => ({ useEditorRef: () => editor, useReadOnly: () => state.readOnly }));
vi.mock('@/features/local-agent/local-agent-store', () => ({
  useLocalAgentStore: () => state.running,
}));

const plot = { id: 'plot-1', type: 'plot', caption: 'Original', children: [{ text: '' }] };

afterEach(() => {
  state.running = state.readOnly = false;
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('resolves the current path on edit and clears automatic bounds', () => {
  const { result } = renderHook(() => useFigureEditor(plot));
  editor.api.findPath.mockReturnValueOnce([3]);
  result.current.updateCaption('Moved');
  expect(editor.tf.setNodes).toHaveBeenCalledWith({ caption: 'Moved' }, { at: [3] });
  result.current.setFields({ yMin: undefined, yMax: 5 });
  expect(editor.tf.setNodes).toHaveBeenCalledWith({ yMax: 5 }, { at: [1] });
  expect(editor.tf.unsetNodes).toHaveBeenCalledWith(['yMin'], { at: [1] });
});

it('skips edits to removed or read-only figures', () => {
  const { result, rerender } = renderHook(() => useFigureEditor(plot));
  editor.api.findPath.mockReturnValueOnce(undefined);
  result.current.updateCaption('Removed');
  editor.api.node.mockReturnValueOnce([{ ...plot, id: 'replacement' }]);
  result.current.updateCaption('Replaced');
  const delayed = result.current.setFields;
  state.readOnly = true;
  rerender();
  delayed({ yMin: undefined });
  result.current.updateCaption('Locked');
  expect(editor.tf.setNodes).not.toHaveBeenCalled();
  expect(editor.tf.unsetNodes).not.toHaveBeenCalled();
});

it('applies delayed edits to the latest figure only while mounted', () => {
  const { result, rerender, unmount } = renderHook(useFigureEditor, { initialProps: plot });
  const delayed = result.current.setFields;
  const latest = { ...plot, caption: 'Latest' };
  rerender(latest);
  editor.api.node.mockReturnValueOnce([latest]);
  delayed((live) => ({ caption: `${live.caption}!` }));
  expect(editor.tf.setNodes).toHaveBeenCalledWith({ caption: 'Latest!' }, { at: [1] });
  unmount();
  delayed({ caption: 'Too late' });
  expect(editor.tf.setNodes).toHaveBeenCalledTimes(1);
});

it('only marks content changes during an agent run', () => {
  vi.useFakeTimers();
  const { result, rerender } = renderHook(useFigureEditor, { initialProps: plot });
  const edited = { ...plot, caption: 'User edit' };
  rerender(edited);
  state.running = true;
  rerender({ ...edited, children: [{ text: '' }] });
  expect(result.current.agentEditing).toBe(false);
  rerender({ ...plot, caption: 'Agent edit' });
  expect(result.current.agentEditing).toBe(true);
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.agentEditing).toBe(false);
});

it('settles promptly after a run and leaves read-only previews alone', () => {
  vi.useFakeTimers();
  state.running = true;
  const { result, rerender } = renderHook(useFigureEditor, { initialProps: plot });
  const edited = { ...plot, caption: 'Agent edit' };
  rerender(edited);
  state.running = false;
  rerender(edited);
  expect(result.current.agentEditing).toBe(true);
  act(() => vi.advanceTimersByTime(350));
  expect(result.current.agentEditing).toBe(false);
  state.running = state.readOnly = true;
  rerender(plot);
  expect(result.current.agentEditing).toBe(false);
});

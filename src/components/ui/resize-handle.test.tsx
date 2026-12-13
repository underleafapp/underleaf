import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ onResize: vi.fn(), readOnly: false }))
vi.mock('@platejs/resizable', () => ({
  Resizable: ({ children }: any) => <div>{children}</div>,
  useResizableValue: () => 220,
  useResizeHandleState: (options: any) => ({ ...state, direction: options.direction, isHorizontal: true, isResizing: false }),
  useResizeHandle: () => ({ props: {} }),
  useResizeHandleValue: () => state.onResize,
}))
import { ResizeHandle, Resizable } from './resize-handle'
beforeEach(() => { state.onResize.mockReset(); state.readOnly = false })
it.each(['left', 'right'] as const)('B05: %s media handle is named, focusable and resizes with arrow keys', direction => {
  render(<div><ResizeHandle options={{ direction }} /></div>)
  const handle = screen.getByRole('slider', { name: `Resize media ${direction}` })
  expect(handle).toHaveAttribute('tabindex', '0')
  expect(handle).toHaveAttribute('aria-valuenow', '220')
  Object.defineProperty(handle.parentElement!, 'offsetWidth', { configurable: true, value: 220 })
  fireEvent.keyDown(handle, { key: 'ArrowRight' })
  expect(state.onResize).toHaveBeenCalledWith({ initialSize: 220, delta: direction === 'left' ? -5 : 5, direction, finished: true })
  fireEvent.keyDown(handle, { key: 'Home' })
  expect(state.onResize).toHaveBeenLastCalledWith(expect.objectContaining({ delta: direction === 'left' ? 64 : -64 }))
})
it('B05: read-only media has no interactive resize handles', () => {
  state.readOnly = true
  render(<ResizeHandle options={{ direction: 'right' }} />)
  expect(screen.queryByRole('slider')).toBeNull()
})

it.each([[100, '100%', 1200], [300, 550, 550]] as const)('B67: keyboard bounds use the media minimum %s and its actual maximum', (minimum, maximum, expectedMaximum) => {
  render(<Resizable options={{ minWidth: minimum, maxWidth: maximum }}><ResizeHandle options={{ direction: 'right' }} /></Resizable>)
  const handle = screen.getByRole('slider')
  Object.defineProperty(handle.parentElement!, 'offsetWidth', { configurable: true, value: 220 })
  expect(handle).toHaveAttribute('aria-valuemin', String(minimum))
  expect(handle).toHaveAttribute('aria-valuemax', String(expectedMaximum))
  fireEvent.keyDown(handle, { key: 'Home' })
  expect(state.onResize).toHaveBeenLastCalledWith(expect.objectContaining({ delta: (minimum - 220) / 2 }))
  fireEvent.keyDown(handle, { key: 'End' })
  expect(state.onResize).toHaveBeenLastCalledWith(expect.objectContaining({ delta: (expectedMaximum - 220) / 2 }))
})

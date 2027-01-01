import { expect, it, vi } from 'vitest'
import { trackResize } from './table-resize'

function pointer(type: string, pointerId = 1) {
  window.dispatchEvent(Object.assign(new Event(type), { pointerId }))
}

it('drops cancelled previews without committing or leaving listeners behind', () => {
  const update = vi.fn(), cleanup = vi.fn()
  const cancel = trackResize(1, update, cleanup)
  pointer('pointermove')
  pointer('pointerup', 2)
  pointer('pointercancel')
  pointer('pointerup')
  cancel()
  expect(update).toHaveBeenCalledExactlyOnceWith(expect.any(Event), false)
  expect(cleanup).toHaveBeenCalledOnce()
})

it('commits only the initiating pointer once', () => {
  const update = vi.fn(), cleanup = vi.fn()
  trackResize(1, update, cleanup)
  pointer('pointercancel', 2)
  pointer('pointerup')
  pointer('pointerup')
  expect(update).toHaveBeenCalledExactlyOnceWith(expect.any(Event), true)
  expect(cleanup).toHaveBeenCalledOnce()
})

it('Escape drops the preview and keeps the saved sizes', () => {
  const update = vi.fn(), cleanup = vi.fn()
  trackResize(1, update, cleanup)
  pointer('pointermove')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
  pointer('pointerup')
  expect(update).toHaveBeenCalledExactlyOnceWith(expect.any(Event), false)
  expect(cleanup).toHaveBeenCalledOnce()
})

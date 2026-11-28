import { describe, expect, it, vi } from 'vitest'
import type { PlateEditor } from 'platejs/react'
import { captureEditorTarget } from './selection-target'

const range = { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 0 } }
const editor = (api: unknown = {}, selection: unknown = range) => ({
  children: [{ id: 'root', type: 'p', children: [{ text: 'source' }] }], selection, api,
}) as PlateEditor

describe('async selection capture guards', () => {
  it('cancels malformed selection paths without throwing', () => {
    const tracked = captureEditorTarget(editor({}, { ...range, anchor: { path: 'bad', offset: 0 } }))
    expect(tracked.hadSelection).toBe(false)
    expect(tracked.resolve()).toBeNull()
  })
  it('cancels a ref-creation race without redirecting insertion', () => {
    const tracked = captureEditorTarget(editor({ rangeRef() { throw new Error('unmounted') } }))
    expect(tracked.resolve()).toBeNull()
  })
  it('cancels a path-query race without throwing', () => {
    const tracked = captureEditorTarget(editor({ hasPath() { throw new Error('stale') } }))
    expect(tracked.resolve()).toBeNull()
  })
  it('releases once and cannot resolve a released snapshot', () => {
    const unref = vi.fn()
    const tracked = captureEditorTarget(editor({ rangeRef: () => ({ current: range, unref }) }))
    tracked.release(); tracked.release()
    expect(unref).toHaveBeenCalledOnce()
    expect(tracked.resolve()).toBeNull()
  })
})

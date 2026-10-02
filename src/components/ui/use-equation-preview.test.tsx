import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useEquationPreview } from './use-equation-preview'

function renderer() {
  const render = vi.fn()
  let release!: () => void
  const ready = new Promise<{ render: typeof render }>(resolve => { release = () => resolve({ render }) })
  return { render, release, load: () => ready }
}

describe('lazy equation preview', () => {
  it('renders only the current expression after typesetting finishes loading', async () => {
    const ref = { current: document.createElement('span') }, engine = renderer()
    const view = renderHook(({ expression }) => useEquationPreview(ref, expression, false, engine.load), { initialProps: { expression: 'old' } })
    expect(ref.current.textContent).toBe('old')
    view.rerender({ expression: 'new' })
    await act(async () => engine.release())
    expect(engine.render).toHaveBeenCalledOnce()
    expect(engine.render).toHaveBeenCalledWith('new', ref.current, expect.objectContaining({ displayMode: false, trust: false }))
  })

  it('does not render into an unmounted equation', async () => {
    const ref = { current: document.createElement('span') }, engine = renderer()
    const view = renderHook(() => useEquationPreview(ref, 'cancelled', true, engine.load))
    view.unmount()
    await act(async () => engine.release())
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('keeps source visible when the renderer fails', async () => {
    const ref = { current: document.createElement('span') }, engine = renderer()
    engine.render.mockImplementation(() => { throw new Error('render failed') })
    renderHook(() => useEquationPreview(ref, 'broken source', true, engine.load))
    await act(async () => engine.release())
    expect(ref.current.textContent).toBe('broken source')
  })
})

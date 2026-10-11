import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useBlockAnchor } from './use-block-anchor'
afterEach(() => { window.history.replaceState({}, '', '/'); document.querySelectorAll('[data-block-id]').forEach(node => node.remove()) })
it('B09: follows a block anchor once hydration renders its target', async () => {
  window.history.replaceState({}, '', '/new?draft=doc#block-target')
  renderHook(() => useBlockAnchor('doc'))
  const block = document.createElement('div')
  block.dataset.blockId = 'target'
  block.scrollIntoView = vi.fn()
  await act(async () => { document.body.append(block); await Promise.resolve() })
  expect(block.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
})

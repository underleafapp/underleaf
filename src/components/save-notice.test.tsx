import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { resetDocumentStore, useDocumentStore } from '@/editor/document/store'
import { SaveNotice } from './save-notice'

afterEach(() => { vi.useRealTimers(); resetDocumentStore() })
const store = () => useDocumentStore.getState()

it('says nothing about a quick save, and speaks up when one takes long', () => {
  vi.useFakeTimers()
  render(<SaveNotice onRetry={() => {}} />)
  act(() => store().setSaveStatus('saving'))
  act(() => { vi.advanceTimersByTime(500) })
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  act(() => { vi.advanceTimersByTime(1_000) })
  expect(screen.getByRole('status')).toHaveTextContent('Saving…')
  act(() => store().markSaved())
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

it('keeps a failure in view through the retries until a save works', () => {
  const onRetry = vi.fn()
  render(<SaveNotice onRetry={onRetry} />)
  act(() => store().setSaveError('The disk is full.'))
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }))
  expect(onRetry).toHaveBeenCalledOnce()
  act(() => store().setSaveStatus('saving'))
  expect(screen.getByRole('status')).toHaveTextContent('Couldn’t save. Try Again')
  expect(screen.getByTitle('The disk is full.')).toBeInTheDocument()
  act(() => store().markSaved())
  expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull()
})

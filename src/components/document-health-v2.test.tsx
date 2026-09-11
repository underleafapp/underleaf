import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { DocumentHealthV2 } from './document-health-v2'
import { useDocumentStore } from '@/editor/document/store'
import { useCompileStore } from '@/lib/compile-store'
import { createFakeOnlinePort } from '@/test/fake-online-port'

const editor = {
  children: [{ id: 'block-1', type: 'p', children: [{ text: 'Hello' }] }],
} as never

describe('DocumentHealthV2', () => {
  const onlinePort = createFakeOnlinePort(true)

  beforeEach(() => {
    onlinePort.setOnline(true)
    useDocumentStore.setState({
      saveStatus: 'saved',
      globalRevision: 1,
      savedRevision: 1,
    })
    useCompileStore.getState().resetCompile()
  })

  it('reports a ready document and exposes its node count', () => {
    render(<DocumentHealthV2 editor={editor} onRetrySave={vi.fn()} onlinePort={onlinePort} />)

    fireEvent.click(screen.getByRole('button', { name: 'Document health: Ready' }))
    expect(screen.getByText('No blocking document issues detected.')).toBeInTheDocument()
    expect(screen.getByText('1 node is ready.')).toBeInTheDocument()
  })

  it('surfaces save errors with a retry action', () => {
    const onRetrySave = vi.fn()
    useDocumentStore.setState({ saveStatus: 'error' })
    render(<DocumentHealthV2 editor={editor} onRetrySave={onRetrySave} onlinePort={onlinePort} />)

    fireEvent.click(screen.getByRole('button', { name: 'Document health: 1 issue' }))
    expect(screen.getByText('Changes are not saved')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }))
    expect(onRetrySave).toHaveBeenCalledTimes(1)
  })

  it('reports offline state from the injected port', () => {
    onlinePort.setOnline(false)
    render(<DocumentHealthV2 editor={editor} onRetrySave={vi.fn()} onlinePort={onlinePort} />)

    expect(screen.getByRole('button', { name: 'Document health: Offline' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Document health: Offline' }))
    expect(screen.getByText('Working offline')).toBeInTheDocument()
  })
})

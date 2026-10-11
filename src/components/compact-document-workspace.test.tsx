import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CompactDocumentWorkspace } from './compact-document-workspace'
it('B02: compact workspace starts on the editor and exposes the other open tools as tabs', () => {
  const select = vi.fn()
  render(<CompactDocumentWorkspace panels={[{ id: 'middle', tabs: ['agent'], activeTab: 'agent' }, { id: 'right-sidebar', tabs: ['editor', 'preview'], activeTab: 'editor' }]} active="editor" onSelect={select} onAddTab={vi.fn()} onRemoveTab={vi.fn()} renderView={view => <p>{view} content</p>} />)
  expect(screen.getByRole('tab', { name: 'Editor' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByText('editor content').closest('[role="tabpanel"]')).not.toHaveAttribute('hidden')
  fireEvent.click(screen.getByRole('tab', { name: 'PDF Preview' }))
  expect(select).toHaveBeenCalledWith('preview')
})

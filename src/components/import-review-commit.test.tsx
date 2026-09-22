import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DocumentImportReviewDialog } from './document-import-review-dialog'
import type { DocumentImportResult } from '@/lib/import-model'

vi.mock('react-pdf', () => ({
  pdfjs: { GlobalWorkerOptions: { workerSrc: '' } },
  Document: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Page: () => <div />,
}))

describe.each(['docx', 'pdf'] as const)('%s import commit', (source) => {
  const file = new File(['document'], `document.${source}`)
  const result: DocumentImportResult = {
    source, title: 'Document', totalPages: 1,
    pages: [{ number: 1, engine: source === 'docx' ? 'docx' : 'text' }],
    items: [{ kind: 'paragraph', page: 1, confidence: 'high', engine: 'text', text: 'Text' }],
  }

  it('prevents duplicate appends and competing actions while saving', async () => {
    let complete!: () => void
    const onAppend = vi.fn(() => new Promise<void>((resolve) => { complete = resolve }))
    const onNewDraft = vi.fn()
    render(<DocumentImportReviewDialog open file={file} result={result} onCancel={vi.fn()} onNewDraft={onNewDraft} onAppend={onAppend} />)
    fireEvent.click(screen.getByRole('button', { name: 'Append to current' }))
    fireEvent.click(screen.getByRole('button', { name: 'Append to current' }))
    await waitFor(() => expect(onAppend).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(screen.getByTestId('import-new-draft')).toBeDisabled()
    expect(onNewDraft).not.toHaveBeenCalled()
    await act(async () => complete())
    expect(screen.getByRole('button', { name: 'Append to current' })).toBeEnabled()
  })

  it('surfaces append errors and allows a retry', async () => {
    const onAppend = vi.fn().mockRejectedValueOnce(new Error('Save failed')).mockResolvedValueOnce(undefined)
    render(<DocumentImportReviewDialog open file={file} result={result} onCancel={vi.fn()} onNewDraft={vi.fn()} onAppend={onAppend} />)
    fireEvent.click(screen.getByRole('button', { name: 'Append to current' }))
    await waitFor(() => expect(screen.getByText('Could not import the document. Please try again.')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Append to current' }))
    await waitFor(() => expect(onAppend).toHaveBeenCalledTimes(2))
  })

  it('disables imports when selected items produce no nodes', () => {
    render(<DocumentImportReviewDialog open file={file} result={{ ...result, items: [{ ...result.items[0], kind: 'paragraph', text: '   ' }] }} onCancel={vi.fn()} onNewDraft={vi.fn()} />)
    expect(screen.getByTestId('import-new-draft')).toBeDisabled()
  })
})

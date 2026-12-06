import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPlateEditor } from 'platejs/react'

import { ExportDialog } from './export-dialog'
import { resetDocumentStore, useDocumentStore } from '@/editor/document/store'

const { previewFirstPage, savePdf, downloadBlob } = vi.hoisted(() => ({
  previewFirstPage: vi.fn(),
  savePdf: vi.fn(async () => true),
  downloadBlob: vi.fn(),
}))

vi.mock('@/editor/export/print/print-document', () => ({
  previewFirstPage,
  savePdf,
}))
vi.mock('@/lib/file-download', () => ({ downloadBlob }))

const editor = createPlateEditor({ value: [{ id: 'paragraph-1', type: 'p', children: [{ text: 'Report' }] }] })

function renderDialog(onOpenChange = vi.fn(), onOpenDocumentSettings = vi.fn()) {
  return render(
    <ExportDialog
      open
      onOpenChange={onOpenChange}
      onOpenDocumentSettings={onOpenDocumentSettings}
      editor={editor}
    />
  )
}

describe('ExportDialog', () => {
  beforeEach(() => {
    resetDocumentStore()
    useDocumentStore.setState({
      title: 'Quarterly Report',
      id: 'document-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      publishing: { paperSize: 'a4', margin: 'normal', style: { bodyFont: 'inter', headingFont: 'inter' }, pageNumbers: true },
      variables: [],
    })
    previewFirstPage.mockClear().mockResolvedValue({ url: 'blob:page-1', pageCount: 1 })
    savePdf.mockClear()
    downloadBlob.mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts on PDF with the saved page settings and a link to change them', () => {
    const onOpenChange = vi.fn()
    const onOpenDocumentSettings = vi.fn()
    renderDialog(onOpenChange, onOpenDocumentSettings)

    expect(screen.getByRole('heading', { name: 'Export' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Save PDF/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'PDF' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('A4 · Normal margins · Inter · Page numbers')).toBeInTheDocument()
    expect(screen.queryByText(/cover/i)).not.toBeInTheDocument()

    screen.getByRole('button', { name: 'Page settings…' }).click()
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onOpenDocumentSettings).toHaveBeenCalledOnce()
  })

  it('saves the PDF once the preview is ready', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    await waitFor(() => expect(screen.getByRole('button', { name: /Save PDF/i })).toBeEnabled(), { timeout: 1000 })
    await userEvent.setup().click(screen.getByRole('button', { name: /Save PDF/i }))

    expect(savePdf).toHaveBeenCalledWith(editor.children, expect.objectContaining({ title: 'Quarterly Report' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('prints the saved cover page as the document holds it', async () => {
    useDocumentStore.setState((state) => ({ publishing: { ...state.publishing, coverPage: { enabled: true, author: 'Ada' } } }))
    renderDialog()
    await waitFor(() => expect(previewFirstPage).toHaveBeenCalledWith(editor.children,
      expect.objectContaining({ publishing: expect.objectContaining({ coverPage: { enabled: true, author: 'Ada' } }) }),
      expect.anything(),
    ), { timeout: 1000 })
  })

  it('does not offer Word export', () => {
    renderDialog()
    expect(screen.queryByRole('radio', { name: 'Word' })).not.toBeInTheDocument()
  })

  it('offers only PDF and the Underleaf file', () => {
    renderDialog()
    expect(screen.getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['PDF', 'Underleaf'])
  })

  it('shows a retryable compile error and closes on Escape', async () => {
    previewFirstPage.mockRejectedValueOnce('cannot reference align')
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    expect(await screen.findByRole('alert', {}, { timeout: 1000 })).toHaveTextContent('Preview could not render: cannot reference align')
    expect(screen.getByRole('button', { name: /Save PDF/i })).toBeDisabled()

    await userEvent.setup().keyboard('{Escape}')
    expect(onOpenChange.mock.calls[0]?.[0]).toBe(false)
  })
})

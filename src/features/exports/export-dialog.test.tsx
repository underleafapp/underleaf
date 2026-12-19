import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPlateEditor } from 'platejs/react'

import { ExportDialog } from './export-dialog'
import { resetDocumentStore, useDocumentStore } from '@/editor/document/store'

const { renderPdf, savePdf, downloadBlob } = vi.hoisted(() => ({
  renderPdf: vi.fn(),
  savePdf: vi.fn(async () => true),
  downloadBlob: vi.fn(),
}))

vi.mock('@/editor/export/print/print-document', () => ({
  renderPdf,
  savePdf,
}))
vi.mock('@/lib/file-download', () => ({ downloadBlob }))

const editor = createPlateEditor({ value: [{ id: 'paragraph-1', type: 'p', children: [{ text: 'Report' }] }] })

function renderDialog(onOpenChange = vi.fn()) {
  return render(
    <ExportDialog
      open
      onOpenChange={onOpenChange}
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
    renderPdf.mockClear().mockResolvedValue({ token: 'job-1', pageCount: 2, byteLength: 120_000, preview: 'data:image/png;base64,' })
    savePdf.mockClear()
    downloadBlob.mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts on PDF, with no page settings in the way', () => {
    renderDialog()

    expect(screen.getByRole('heading', { name: 'Download' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Download PDF/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'PDF' })).toBeChecked()
    expect(screen.queryByText('A PDF that matches the page.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Page settings/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
  })

  it('shows the page count and size of the printed PDF', async () => {
    renderDialog()
    expect(await screen.findByText(/2 pages, about/, {}, { timeout: 1000 })).toBeInTheDocument()
  })

  it('saves the PDF once the preview is ready', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    await waitFor(() => expect(screen.getByRole('button', { name: /Download PDF/i })).toBeEnabled(), { timeout: 1000 })
    await userEvent.setup().click(screen.getByRole('button', { name: /Download PDF/i }))

    expect(savePdf).toHaveBeenCalledWith('job-1')
    expect(renderPdf).toHaveBeenCalledWith(editor.children, expect.objectContaining({ title: 'Quarterly Report' }), expect.anything())
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('prints the saved cover page as the document holds it', async () => {
    useDocumentStore.setState((state) => ({ publishing: { ...state.publishing, coverPage: { enabled: true, author: 'Ada' } } }))
    renderDialog()
    await waitFor(() => expect(renderPdf).toHaveBeenCalledWith(editor.children,
      expect.objectContaining({ publishing: expect.objectContaining({ coverPage: { enabled: true, author: 'Ada' } }) }),
      expect.anything(),
    ), { timeout: 1000 })
  })

  it('offers PDF, editable downloads and the Underleaf file', () => {
    renderDialog()
    expect(screen.getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value))
      .toEqual(['pdf', 'docx', 'markdown', 'html', 'text', 'underleaf'])
  })

  it('downloads the current editor content when plain text is selected', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: 'Plain text' }))
    await user.click(screen.getByRole('button', { name: 'Download text' }))
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'Quarterly_Report.txt'))
    expect(savePdf).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows a retryable compile error and closes on Escape', async () => {
    renderPdf.mockRejectedValueOnce('cannot reference align')
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    expect(await screen.findByRole('alert', {}, { timeout: 1000 })).toHaveTextContent('Preview could not render: cannot reference align')
    expect(screen.getByRole('button', { name: /Download PDF/i })).toBeDisabled()

    await userEvent.setup().keyboard('{Escape}')
    expect(onOpenChange.mock.calls[0]?.[0]).toBe(false)
  })
})

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createPlateEditor } from 'platejs/react'

import { ExportDialog } from './export-dialog'
import { resetDocumentStore, useDocumentStore } from '@/editor/document/store'

const { buildPrintView, printDocument, plateToDocxBlob, plateToMarkdown, plateToHtml, downloadBlob } = vi.hoisted(() => ({
  buildPrintView: vi.fn(),
  printDocument: vi.fn(async () => undefined),
  plateToDocxBlob: vi.fn(),
  plateToMarkdown: vi.fn(() => '# Report'),
  plateToHtml: vi.fn(async () => '<h1>Report</h1>'),
  downloadBlob: vi.fn(),
}))
const { checkDocxExport } = vi.hoisted(() => ({ checkDocxExport: vi.fn() }))

vi.mock('@/editor/export/print/print-view', () => ({
  buildPrintView,
  printDocument,
}))
vi.mock('@/editor/export/docx', () => ({ plateToDocxBlob }))
vi.mock('@/editor/export/markdown', () => ({ plateToMarkdown }))
vi.mock('@/editor/export/html', () => ({ plateToHtml, wrapHtmlDocument: (html: string) => html }))
vi.mock('@/lib/file-download', () => ({ downloadBlob }))
vi.mock('@/lib/payments', () => ({ checkDocxExport }))
vi.mock('@/components/print-frame', () => ({
  PrintFrame: () => <div data-testid="print-frame" />,
}))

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
      publishing: { paperSize: 'a4', margin: 'normal', fontFamily: 'Inter', pageNumbers: true },
      variables: [],
    })
    buildPrintView.mockClear().mockResolvedValue({ html: '<p>Report</p>', diagnostics: [], sheetWidthPx: 794 })
    printDocument.mockClear()
    plateToDocxBlob.mockResolvedValue(new Blob(['docx']))
    checkDocxExport.mockResolvedValue({ allowed: true, remaining: 49 })
    checkDocxExport.mockClear()
    downloadBlob.mockClear()
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts with a calm PDF-first export action and saved-settings summary', () => {
    const onOpenChange = vi.fn()
    const onOpenDocumentSettings = vi.fn()
    renderDialog(onOpenChange, onOpenDocumentSettings)

    expect(screen.getByRole('heading', { name: 'Export' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Print or save PDF/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /PDF.*Best for sharing/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('A4 · Normal margins · Inter · Page numbers')).toBeInTheDocument()
    expect(screen.queryByText('Paper size')).not.toBeInTheDocument()
    expect(screen.queryByText('Typeface')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Author Name')).not.toBeInTheDocument()

    screen.getByRole('button', { name: 'Document Settings…' }).click()
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onOpenDocumentSettings).toHaveBeenCalledOnce()
  })

  it('opens the print dialog for the default PDF once the preview is ready', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    await waitFor(() => expect(screen.getByRole('button', { name: /Print or save PDF/i })).toBeEnabled(), { timeout: 1000 })
    await userEvent.setup().click(screen.getByRole('button', { name: /Print or save PDF/i }))

    expect(printDocument).toHaveBeenCalledWith(editor.children, expect.objectContaining({ title: 'Quarterly Report' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('exposes only orientation for Word and defaults to portrait', async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole('button', { name: /Word.*Editable document/i }))

    expect(screen.getByRole('button', { name: /Export Word/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Portrait.*Standard pages/i })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: /Landscape.*Wide layouts/i }))
    expect(screen.getByRole('button', { name: /Landscape.*Wide layouts/i })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: /Export Word/i }))
    expect(checkDocxExport).toHaveBeenCalledOnce()
    expect(plateToDocxBlob).toHaveBeenCalledWith(
      editor.children,
      expect.objectContaining({ orientation: 'landscape' })
    )
    expect(screen.queryByText('Paper size')).not.toBeInTheDocument()
  })

  it('does not generate or download DOCX when the weekly quota denies export', async () => {
    checkDocxExport.mockResolvedValueOnce({ allowed: false, remaining: 0 })
    const user = userEvent.setup()
    renderDialog()
    await user.click(screen.getByRole('button', { name: /Word.*Editable document/i }))
    await user.click(screen.getByRole('button', { name: /Export Word/i }))
    expect(plateToDocxBlob).not.toHaveBeenCalled()
    expect(downloadBlob).not.toHaveBeenCalled()
  })

  it('keeps source download and copy actions behind More formats', async () => {
    const user = userEvent.setup()
    renderDialog()

    expect(screen.queryByText('Markdown')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /More formats/i }))
    await user.click(screen.getByRole('button', { name: /Markdown.*Portable plain text/i }))

    expect(screen.getByRole('textbox', { name: 'Markdown output' })).toHaveValue('# Report')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('# Report')
    await user.click(screen.getByRole('button', { name: /Download Markdown/i }))
    expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'Quarterly_Report.md')
  })

  it('does not download a failed source conversion as if it were a document', async () => {
    plateToMarkdown.mockImplementationOnce(() => { throw new Error('internal /private/path') })
    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole('button', { name: /More formats/i }))
    await user.click(screen.getByRole('button', { name: /Markdown.*Portable plain text/i }))

    expect(screen.getByRole('alert')).toHaveTextContent('Could not generate Markdown.')
    expect(screen.queryByText(/private\/path/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Download Markdown/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled()
    expect(downloadBlob).not.toHaveBeenCalled()
  })

  it('ignores malformed cover details instead of rendering invalid values', async () => {
    useDocumentStore.setState((state) => ({
      publishing: { ...state.publishing, coverPage: { enabled: true, lines: [null, { label: 42, value: 'Valid' }] } },
    }))
    const user = userEvent.setup()
    renderDialog()
    await user.click(screen.getByRole('button', { name: /Preview/i }))
    await user.click(screen.getByRole('button', { name: /Cover page.*Included/i }))

    expect(screen.getByPlaceholderText('Value')).toHaveValue('Valid')
    expect(screen.getAllByPlaceholderText('Label')).toHaveLength(1)
  })

  it('reveals cover details only through the PDF options disclosure', async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole('button', { name: /Preview/i }))
    expect(screen.queryByRole('switch', { name: /Include cover page/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Cover page.*Not included/i }))
    expect(screen.getByRole('switch', { name: /Include cover page/i })).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByPlaceholderText('Author Name')).not.toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: /Include cover page/i }))
    expect(screen.getByPlaceholderText('Author Name')).toBeInTheDocument()
  })

  it('shows a retryable compile error and closes on Escape', async () => {
    buildPrintView.mockRejectedValueOnce(new Error('print failed'))
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    expect(await screen.findByRole('alert', {}, { timeout: 1000 })).toHaveTextContent('Preview could not render.')

    await userEvent.setup().keyboard('{Escape}')
    expect(onOpenChange.mock.calls[0]?.[0]).toBe(false)
  })

  it.each(['trashed', 'deleted'] as const)('keeps PDF cover options local to the export while the document is %s', async (availability) => {
    useDocumentStore.getState().setRemoteAvailability(availability)
    const before = useDocumentStore.getState()
    const user = userEvent.setup()
    renderDialog()
    await user.click(screen.getByRole('button', { name: /Preview/i }))
    await user.click(screen.getByRole('button', { name: /Cover page.*Not included/i }))
    await user.click(screen.getByRole('switch', { name: /Include cover page/i }))
    await user.type(screen.getByPlaceholderText('Author Name'), 'Recovery author')
    await waitFor(() => expect(buildPrintView).toHaveBeenCalledWith(editor.children,
      expect.objectContaining({ publishing: expect.objectContaining({ coverPage: expect.objectContaining({ enabled: true, author: 'Recovery author' }) }) }),
      expect.anything(),
    ))
    expect(useDocumentStore.getState().publishing).toBe(before.publishing)
    expect(useDocumentStore.getState().globalRevision).toBe(before.globalRevision)
    expect(screen.getByRole('button', { name: /Print or save PDF/i })).toBeEnabled()
  })
})

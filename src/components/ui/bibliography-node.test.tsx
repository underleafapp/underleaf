import * as React from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDocumentStore } from '@/editor/document/store'
import { BibliographyElement } from './bibliography-node'

const mocks = vi.hoisted(() => ({ children: [] as unknown[], readOnly: false, setNodes: vi.fn() }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useEditorRef: () => ({ api: { findPath: () => [1] }, tf: { setNodes: mocks.setNodes, withoutNormalizing: (run: () => void) => run() }, children: mocks.children }),
  useEditorSelector: (selector: (editor: { children: unknown[] }) => unknown) => selector({ children: mocks.children }),
  useReadOnly: () => mocks.readOnly,
  useSelected: () => false,
}))

const text = (value: string) => ({ text: value })
const entries = [
  { key: 'smith2020', type: 'article', title: 'A study of things', authors: ['Smith, Jane', 'Doe, John'], year: 2020, venue: 'Journal of Things' },
  { key: 'lee2019', type: 'book', title: 'Big Book', authors: ['Lee, Kim'], year: 2019, publisher: 'MIT Press' },
  { key: 'unused', type: 'misc', title: 'Never cited', year: 2000 },
]
const bibliography = (extra: Record<string, unknown> = {}) => ({ id: 'bib', type: 'bibliography', style: 'ieee', entries, children: [text('')], ...extra })
const renderBibliography = (node = bibliography()) => {
  mocks.children = [{ id: 'p', type: 'p', children: [text('See '), { type: 'cite', keys: ['lee2019'], children: [text('')] }, { type: 'cite', keys: ['smith2020'], children: [text('')] }] }, node]
  return render(<BibliographyElement {...({ element: node, attributes: {}, children: null } as never)} />)
}

beforeEach(() => {
  mocks.setNodes.mockClear()
  mocks.readOnly = false
  useDocumentStore.setState({ publishing: {} })
})

describe('BibliographyElement', () => {
  it('lists the cited entries as print does, in citation order, and shows uncited ones on request', async () => {
    const user = userEvent.setup()
    renderBibliography()
    let rows = await screen.findAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent(/^\[1\].*Big Book.*lee2019/)
    expect(rows[1]).toHaveTextContent(/^\[2\].*A study of things.*smith2020/i)
    await user.click(screen.getByRole('button', { name: 'Show 1 not cited' }))
    rows = screen.getAllByRole('listitem')
    expect(rows[2]).toHaveTextContent(/^–.*Never cited.*unused/)
  })

  it('changes the style and the title', async () => {
    const user = userEvent.setup()
    renderBibliography()
    await user.click(screen.getByLabelText('Citation style'))
    await user.click(await screen.findByRole('option', { name: 'APA' }))
    expect(mocks.setNodes).toHaveBeenLastCalledWith({ style: 'apa' }, { at: [1] })
    const title = screen.getByLabelText('Bibliography title')
    await user.clear(title)
    await user.type(title, 'Works cited')
    await user.tab()
    expect(mocks.setNodes).toHaveBeenLastCalledWith({ title: 'Works cited' }, { at: [1] })
  })

  it('adds an entry with a suggested key and validates it inline', async () => {
    const user = userEvent.setup()
    renderBibliography()
    await user.click(screen.getByRole('button', { name: /Add entry/ }))
    const form = screen.getByRole('form', { name: 'New bibliography entry' })
    await user.click(within(form).getByRole('button', { name: 'Add entry' }))
    expect(within(form).getAllByRole('alert').map((alert) => alert.textContent)).toEqual(['Required', 'Required'])
    expect(mocks.setNodes).not.toHaveBeenCalled()

    await user.type(within(form).getByLabelText('Title'), 'New findings')
    await user.type(within(form).getByLabelText('Authors'), 'Ng, Ann')
    await user.type(within(form).getByLabelText('Year'), '2021')
    expect(within(form).getByLabelText('Key')).toHaveValue('ng2021')
    await user.click(within(form).getByRole('button', { name: 'Add entry' }))
    expect(mocks.setNodes).toHaveBeenCalledWith({ entries: [...entries, { key: 'ng2021', type: 'article', title: 'New findings', authors: ['Ng, Ann'], year: 2021 }] }, { at: [1] })
  })

  it('rejects a duplicate key and a malformed DOI on edit, then saves a fix', async () => {
    const user = userEvent.setup()
    renderBibliography()
    await user.click(await screen.findByRole('button', { name: 'Edit lee2019' }))
    const form = screen.getByRole('form', { name: 'Edit lee2019' })
    const key = within(form).getByLabelText('Key')
    await user.clear(key)
    await user.type(key, 'smith2020')
    // Details open on their own when the entry already has some.
    expect(within(form).getByRole('button', { name: 'Fewer fields' })).toBeInTheDocument()
    await user.type(within(form).getByLabelText('DOI'), 'https://doi.org/10.1/x')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByText('Another entry already uses this key')).toBeInTheDocument()
    expect(within(form).getByText(/bare DOI/)).toBeInTheDocument()
    expect(mocks.setNodes).not.toHaveBeenCalled()

    await user.clear(key)
    await user.type(key, 'lee2019b')
    await user.clear(within(form).getByLabelText('DOI'))
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(mocks.setNodes).toHaveBeenCalledWith({ entries: [entries[0], { ...entries[1], key: 'lee2019b' }, entries[2]] }, { at: [1] })
    // The citation of the renamed entry follows it.
    expect(mocks.setNodes).toHaveBeenCalledWith({ keys: ['lee2019b'] }, { at: [0, 1] })
  })

  it('asks before deleting an entry that is cited', async () => {
    const user = userEvent.setup()
    renderBibliography()
    await user.click(await screen.findByRole('button', { name: 'Edit smith2020' }))
    await user.click(screen.getByRole('button', { name: 'Delete smith2020' }))
    expect(mocks.setNodes).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('smith2020 is cited once')
    await user.click(screen.getByRole('button', { name: 'Delete smith2020' }))
    expect(mocks.setNodes).toHaveBeenCalledWith({ entries: [entries[1], entries[2]] }, { at: [1] })
  })

  it('deletes an entry', async () => {
    const user = userEvent.setup()
    renderBibliography()
    await user.click(screen.getByRole('button', { name: 'Show 1 not cited' }))
    await user.click(await screen.findByRole('button', { name: 'Edit unused' }))
    await user.click(screen.getByRole('button', { name: 'Delete unused' }))
    expect(mocks.setNodes).toHaveBeenCalledWith({ entries: entries.slice(0, 2) }, { at: [1] })
  })

  it('keeps the JSON escape hatch, validated by the same schema', async () => {
    const user = userEvent.setup()
    renderBibliography()
    await user.click(screen.getByRole('button', { name: 'Edit bibliography data' }))
    const area = screen.getByLabelText('Bibliography data (JSON)')
    await user.clear(area)
    await user.click(area)
    await user.paste('{"entries":[{"key":"x"}]}')
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(screen.getByRole('alert')).toHaveTextContent('entries.0.type')
    expect(mocks.setNodes).not.toHaveBeenCalled()
  })

  it('imports pasted BibTeX into the entry list', async () => {
    const user = userEvent.setup()
    renderBibliography()
    await user.click(screen.getByRole('button', { name: 'Import BibTeX' }))
    await user.click(screen.getByLabelText('BibTeX to import'))
    await user.paste('@article{new1, title={Imported}, author={Zed, Zoe}, year=2022, journal={J}}')
    await user.click(screen.getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(mocks.setNodes).toHaveBeenCalledWith({ entries: expect.arrayContaining([expect.objectContaining({ key: 'new1', title: 'Imported' })]) }, { at: [1] }))
    expect(await screen.findByText(/Imported 1 new/)).toBeInTheDocument()
  })

  it('is read-only without editing controls, and flags invalid data', () => {
    mocks.readOnly = true
    const { unmount } = renderBibliography()
    expect(screen.queryByRole('button', { name: /Add entry/ })).toBeNull()
    expect(screen.queryByLabelText('Citation style')).toBeNull()
    unmount()
    mocks.readOnly = false
    act(() => undefined)
    renderBibliography(bibliography({ entries: [{ key: 'a' }] }))
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid bibliography data')
  })

  it('warns when this is not the bibliography that renders', () => {
    const second = bibliography({ id: 'bib2' })
    mocks.children = [bibliography(), second]
    render(<BibliographyElement {...({ element: second, attributes: {}, children: null } as never)} />)
    expect(screen.getByRole('status')).toHaveTextContent('Only the first bibliography')
  })
})

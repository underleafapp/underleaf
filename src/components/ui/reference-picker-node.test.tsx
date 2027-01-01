import * as React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDocumentStore } from '@/editor/document/store'
import { ReferencePickerElement } from './reference-picker-node'

const mocks = vi.hoisted(() => ({ children: [] as unknown[], insertRef: vi.fn(), insertCite: vi.fn(), cancel: vi.fn() }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  useEditorRef: () => ({ children: mocks.children }),
}))
vi.mock('@/components/editor/reference-transforms', () => ({
  insertRef: mocks.insertRef,
  insertCite: mocks.insertCite,
  cancelReferencePicker: mocks.cancel,
}))

const text = (value: string) => ({ text: value })
const entries = [
  { key: 'smith2020', type: 'article', title: 'A study of things', authors: ['Smith, Jane', 'Doe, John'], year: 2020 },
  { key: 'lee2019', type: 'book', title: 'Big Book', authors: ['Lee, Kim'], year: 2019 },
  { key: 'ng2018', type: 'book', title: 'Third Work', authors: ['Ng, Ann'], year: 2018 },
]
const document = () => [
  { id: 'h1', type: 'h1', children: [text('Introduction')] },
  { id: 'fig1', type: 'img', url: 'https://x/a.png', caption: 'Architecture overview', children: [text('')] },
  { id: 'fig2', type: 'img', url: 'https://x/b.png', children: [text('')] },
  { id: 'tab1', type: 'table', caption: 'Results', children: [{ type: 'tr', children: [{ type: 'td', children: [{ type: 'p', children: [text('x')] }] }] }] },
  { id: 'eq1', type: 'equation', texExpression: 'a = b', children: [text('')] },
  { id: 'bib', type: 'bibliography', style: 'ieee', entries, children: [text('')] },
]
const element = (mode: 'ref' | 'cite', extra = {}) => ({ type: 'reference_input', mode, children: [text('')], ...extra })
const renderPicker = (mode: 'ref' | 'cite', extra = {}) => render(<ReferencePickerElement {...({ element: element(mode, extra), attributes: {}, children: null } as never)} />)

beforeEach(() => {
  mocks.children = document()
  mocks.insertRef.mockClear(); mocks.insertCite.mockClear(); mocks.cancel.mockClear()
  useDocumentStore.setState({ publishing: { headingNumbering: '1.1' } })
})

describe('reference picker', () => {
  it('lists referenceable blocks with their numbers and captions', async () => {
    renderPicker('ref')
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      'Section 1Introduction',
      'Figure 1Architecture overview',
      'Figure 2image',
      'Table 1Results',
      'Equation (1)a = b',
    ])
  })

  it('focuses the search input when opened', async () => {
    renderPicker('ref')
    expect(await screen.findByRole('combobox', { name: 'Search references' })).toHaveFocus()
  })

  it('inserts the chosen target as a full or number-only ref', async () => {
    const user = userEvent.setup()
    renderPicker('ref')
    await user.click(await screen.findByRole('option', { name: /Table 1/ }))
    expect(mocks.insertRef).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ mode: 'ref' }), 'tab1', false)
  })

  it('filters by number, caption or kind, and inserts number-only with Shift+Enter', async () => {
    const user = userEvent.setup()
    renderPicker('ref')
    await user.type(await screen.findByRole('combobox'), 'architecture')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(mocks.insertRef).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'fig1', true)
  })

  it('honours the number-only checkbox', async () => {
    const user = userEvent.setup()
    renderPicker('ref')
    await user.click(await screen.findByRole('checkbox', { name: 'Number only' }))
    await user.click(screen.getByRole('option', { name: /Equation/ }))
    expect(mocks.insertRef).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'eq1', true)
  })

  it('explains an empty document', async () => {
    mocks.children = [{ id: 'p', type: 'p', children: [text('hi')] }]
    renderPicker('ref')
    expect(await screen.findByText(/Nothing to reference yet/)).toBeInTheDocument()
  })

  it('cancels with Escape and restores the typed trigger', async () => {
    const user = userEvent.setup()
    renderPicker('cite', { trigger: '@' })
    await user.type(await screen.findByRole('combobox'), 'sm{Escape}')
    expect(mocks.cancel).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ trigger: '@' }), 'sm', true)
  })

  it('removes the picker on Backspace in an empty search without restoring text', async () => {
    const user = userEvent.setup()
    renderPicker('cite', { trigger: '@' })
    await user.type(await screen.findByRole('combobox'), '{Backspace}')
    expect(mocks.cancel).toHaveBeenCalledWith(expect.anything(), expect.anything(), '', false)
  })
})

describe('citation picker', () => {
  it('searches entries by key, author, year and title', async () => {
    const user = userEvent.setup()
    renderPicker('cite')
    const search = await screen.findByRole('combobox')
    expect(screen.getAllByRole('option')).toHaveLength(3)
    await user.type(search, 'doe')
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['smith2020Smith & Doe (2020) A study of things'])
    await user.clear(search)
    await user.type(search, '2018')
    expect(screen.getAllByRole('option')).toHaveLength(1)
  })

  it('inserts the highlighted entry on Enter', async () => {
    const user = userEvent.setup()
    renderPicker('cite')
    await user.type(await screen.findByRole('combobox'), 'lee{Enter}')
    expect(mocks.insertCite).toHaveBeenCalledWith(expect.anything(), expect.anything(), { keys: ['lee2019'], locator: '', prose: false })
  })

  it('selects several entries with a locator and the prose form', async () => {
    const user = userEvent.setup()
    renderPicker('cite')
    await user.click(await screen.findByRole('option', { name: /smith2020/ }))
    await user.click(screen.getByRole('option', { name: /ng2018/ }))
    await user.type(screen.getByLabelText('Locator'), 'p. 4')
    await user.click(screen.getByRole('checkbox', { name: 'Prose form' }))
    await user.click(screen.getByRole('button', { name: 'Insert 2 citations' }))
    expect(mocks.insertCite).toHaveBeenCalledWith(expect.anything(), expect.anything(), { keys: ['smith2020', 'ng2018'], locator: 'p. 4', prose: true })
  })

  it('adds with Shift+Enter and inserts with Enter', async () => {
    const user = userEvent.setup()
    renderPicker('cite')
    const search = await screen.findByRole('combobox')
    await user.type(search, 'smith{Shift>}{Enter}{/Shift}')
    expect(mocks.insertCite).not.toHaveBeenCalled()
    await user.clear(search)
    await user.type(search, 'ng{Enter}')
    expect(mocks.insertCite).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ keys: ['smith2020'] }))
  })

  it('says when there are no entries', async () => {
    mocks.children = [{ id: 'p', type: 'p', children: [text('hi')] }]
    renderPicker('cite')
    expect(await screen.findByText(/No bibliography entries yet/)).toBeInTheDocument()
  })
})

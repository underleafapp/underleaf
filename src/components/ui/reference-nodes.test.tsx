import * as React from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDocumentStore } from '@/editor/document/store'
import { CiteElement, RefElement } from './reference-nodes'

const mocks = vi.hoisted(() => ({ children: [] as unknown[] }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  useEditorSelector: (selector: (editor: { children: unknown[] }) => unknown) => selector({ children: mocks.children }),
  useEditorRef: () => ({ children: mocks.children }),
}))

const text = (value: string) => ({ text: value })
const p = (id: string, ...children: unknown[]) => ({ id, type: 'p', children })
const ref = (target: string, form?: string) => ({ type: 'ref', target, ...(form ? { form } : {}), children: [text('')] })
const cite = (keys: string[], extra: Record<string, unknown> = {}) => ({ type: 'cite', keys, ...extra, children: [text('')] })
const entries = [
  { key: 'smith2020', type: 'article', title: 'A study', authors: ['Smith, Jane', 'Doe, John'], year: 2020 },
  { key: 'lee2019', type: 'book', title: 'Big Book', authors: ['Lee, Kim'], year: 2019 },
]
const bibliography = (style = 'ieee') => ({ id: 'bib', type: 'bibliography', style, entries, children: [text('')] })

function document(refs: unknown[]) {
  return [
    { id: 'h1', type: 'h1', children: [text('Intro')] },
    { id: 'h2', type: 'h2', children: [text('Methods')] },
    { id: 'fig1', type: 'img', url: 'https://x/a.png', caption: 'First', children: [text('')] },
    { id: 'fig2', type: 'img', url: 'https://x/b.png', caption: 'Second', children: [text('')] },
    { id: 'eq1', type: 'equation', texExpression: 'a=b', children: [text('')] },
    { id: 'eq2', type: 'equation', texExpression: 'c=d', children: [text('')] },
    { id: 'eq3', type: 'equation', texExpression: 'e=f', children: [text('')] },
    p('para', ...refs),
    bibliography(),
  ]
}

const chip = (kind: string) => document.querySelector(`[data-reference-chip="${kind}"]`) as HTMLElement
const editor = {}
const props = (element: unknown) => ({ editor, element, attributes: {}, children: null }) as never

beforeEach(() => {
  useDocumentStore.setState({ publishing: {} })
})

describe('RefElement', () => {
  it.each([
    [ref('fig2'), 'Figure 2'],
    [ref('eq3'), 'Equation (3)'],
    [ref('eq3', 'number'), '(3)'],
    [ref('h2'), 'Section “Methods”'],
    [ref('nope'), '??'],
    [ref('para'), '??'],
  ])('shows the PDF label for %j as %s', (node, label) => {
    mocks.children = document([node])
    render(<RefElement {...props(node)} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })

  it('shows section numbers once heading numbering is on, and follows publishing changes', () => {
    const node = ref('h2')
    mocks.children = document([node])
    render(<RefElement {...props(node)} />)
    expect(screen.getByText('Section “Methods”')).toBeInTheDocument()
    act(() => useDocumentStore.setState({ publishing: { headingNumbering: '1.1' } }))
    expect(screen.getByText('Section 1.1')).toBeInTheDocument()
  })

  it('marks broken references in red with an explanation', () => {
    const node = ref('nope')
    mocks.children = document([node])
    const { container } = render(<RefElement {...props(node)} />)
    const broken = container.querySelector('[data-reference-chip="ref"]') as HTMLElement
    expect(broken).toHaveClass('text-destructive')
    expect(broken.title).toContain('nope')
  })
})

describe('CiteElement', () => {
  it.each([
    [cite(['smith2020']), '[1]'],
    [cite(['lee2019']), '[2]'],
    [cite(['lee2019'], { locator: 'p. 4' }), '[2, p. 4]'],
    [cite(['smith2020', 'lee2019']), '[1], [2]'],
    [cite(['missing']), '[?]'],
  ])('shows the PDF label for %j as %s', async (node, label) => {
    mocks.children = document([cite(['smith2020']), cite(['lee2019']), node])
    const { container } = render(<CiteElement {...props(node)} />)
    await waitFor(() => expect(container.querySelector('[data-reference-chip="cite"]')).toHaveTextContent(label))
  })

  it('shows author-date forms for author-date styles', async () => {
    const node = cite(['smith2020'], { locator: 'p. 4' })
    mocks.children = [p('para', node), { ...bibliography('apa') }]
    const { container } = render(<CiteElement {...props(node)} />)
    await waitFor(() => expect(container.querySelector('[data-reference-chip="cite"]')).toHaveTextContent('(Smith & Doe, 2020, p. 4)'))
  })
})

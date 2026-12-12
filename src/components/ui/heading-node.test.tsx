import * as React from 'react'
import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDocumentStore } from '@/editor/document/store'
import { H1Element, H2Element, H3Element } from './heading-node'

const mocks = vi.hoisted(() => ({ children: [] as unknown[] }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children, className, attributes }: { children: React.ReactNode; className?: string; attributes?: Record<string, unknown> }) => (
    <div className={className} data-testid="heading" {...attributes}>{children}</div>
  ),
  useEditorSelector: (selector: (editor: { children: unknown[] }) => unknown) => selector({ children: mocks.children }),
  useEditorRef: () => ({ children: mocks.children }),
}))

const heading = (id: string, level: number, value: string) => ({ id, type: `h${level}`, children: [{ text: value }] })
const props = (element: unknown) => ({ element, attributes: {}, children: null }) as never
const numberOf = (container: HTMLElement) => container.querySelector('[data-testid="heading"] .ul-heading-number')?.textContent ?? null

beforeEach(() => {
  useDocumentStore.setState({ publishing: {} })
})

describe('HeadingElement numbering', () => {
  it('shows no number while heading numbering is off', () => {
    const node = heading('a', 1, 'Intro')
    mocks.children = [node]
    const { container } = render(<H1Element {...props(node)} />)
    expect(numberOf(container)).toBeNull()
  })

  it('numbers an h2 with no h1 above it 1, not 0.1', () => {
    const orphan = heading('a', 2, 'Orphan')
    const child = heading('b', 3, 'Child')
    const top = heading('c', 1, 'Top')
    const under = heading('d', 2, 'Under')
    mocks.children = [orphan, child, top, under]
    useDocumentStore.setState({ publishing: { headingNumbering: '1.1' } })
    expect(numberOf(render(<H2Element {...props(orphan)} />).container)).toBe('1')
    // "1.1" numbers two levels, so an h3 has no number, as in the PDF.
    expect(numberOf(render(<H3Element {...props(child)} />).container)).toBeNull()
    expect(numberOf(render(<H1Element {...props(top)} />).container)).toBe('1')
    expect(numberOf(render(<H2Element {...props(under)} />).container)).toBe('1.1')
  })

  it('drops the number when numbering is turned off', () => {
    const node = heading('a', 1, 'Intro')
    mocks.children = [node]
    useDocumentStore.setState({ publishing: { headingNumbering: 'I' } })
    const { container } = render(<H1Element {...props(node)} />)
    expect(numberOf(container)).toBe('I')
    act(() => useDocumentStore.setState({ publishing: {} }))
    expect(numberOf(container)).toBeNull()
  })

  it('numbers only as many levels as the pattern has parts, as the PDF does', () => {
    const top = heading('a', 1, 'Top')
    const under = heading('b', 2, 'Under')
    mocks.children = [top, under]
    useDocumentStore.setState({ publishing: { headingNumbering: '1' } })
    expect(numberOf(render(<H1Element {...props(top)} />).container)).toBe('1')
    expect(numberOf(render(<H2Element {...props(under)} />).container)).toBeNull()
  })
})

import * as React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDocumentStore } from '@/editor/document/store'
import { TheoremElement } from './theorem-node'

const mocks = vi.hoisted(() => ({
  children: [] as unknown[],
  setNodes: vi.fn(),
  unsetNodes: vi.fn(),
}))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children, ...rest }: { children: React.ReactNode } & Record<string, unknown>) => <div data-theorem-kind={rest['data-theorem-kind'] as string}>{children}</div>,
  useEditorSelector: (selector: (editor: { children: unknown[] }) => unknown) => selector({ children: mocks.children }),
  useEditorRef: () => ({ children: mocks.children }),
}))

const theorem = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, type: 'theorem', kind, ...extra, children: [{ type: 'p', children: [{ text: 'x' }] }] })
const renderTheorem = (element: Record<string, unknown>) => render(
  <TheoremElement {...({ element, attributes: {}, children: <p>body</p>, className: undefined, editor: { api: { findPath: () => [3] }, tf: { setNodes: mocks.setNodes, unsetNodes: mocks.unsetNodes } } } as never)} />,
)

beforeEach(() => {
  useDocumentStore.setState({ publishing: {} })
  mocks.setNodes.mockClear()
  mocks.unsetNodes.mockClear()
})

describe('TheoremElement', () => {
  it('shows the PDF label with amsthm numbering and the kind and title controls', () => {
    const lemma = theorem('b', 'lemma', { title: 'Key' })
    mocks.children = [theorem('a', 'theorem'), lemma, theorem('c', 'definition')]
    renderTheorem(lemma)
    // The run-in header print sets: label, title in parentheses, period.
    expect(screen.getByText('Lemma 2 (Key).')).toBeInTheDocument()
    expect((screen.getByLabelText('Theorem title') as HTMLInputElement).value).toBe('Key')
    expect(screen.getByLabelText('Theorem kind')).toHaveTextContent('Lemma')
    expect(screen.getByText('body')).toBeInTheDocument()
  })

  it('shows an unnumbered proof with its replaceable title', () => {
    const proof = theorem('p', 'proof', { title: 'Proof of Lemma 2' })
    mocks.children = [proof]
    renderTheorem(proof)
    expect(screen.getByText('Proof of Lemma 2.')).toBeInTheDocument()
    expect(screen.getByLabelText('Proof title')).toBeInTheDocument()
  })

  it('changes the kind and sets or clears the title through Slate transforms', async () => {
    const node = theorem('a', 'theorem')
    mocks.children = [node]
    renderTheorem(node)
    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Theorem kind'))
    await user.click(await screen.findByRole('option', { name: 'Definition' }))
    expect(mocks.setNodes).toHaveBeenCalledWith({ kind: 'definition' }, { at: [3] })
    fireEvent.change(screen.getByLabelText('Theorem title'), { target: { value: 'New' } })
    expect(mocks.setNodes).toHaveBeenCalledWith({ title: 'New' }, { at: [3] })
  })

  it('removes the title when it is cleared', () => {
    const node = theorem('a', 'theorem', { title: 'Old' })
    mocks.children = [node]
    renderTheorem(node)
    fireEvent.change(screen.getByLabelText('Theorem title'), { target: { value: '' } })
    expect(mocks.unsetNodes).toHaveBeenCalledWith('title', { at: [3] })
  })
})

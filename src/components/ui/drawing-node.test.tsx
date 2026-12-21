import * as React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DrawingElement } from './drawing-node'

const mocks = vi.hoisted(() => ({ readOnly: false, setNodes: vi.fn() }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useEditorRef: () => ({ api: { findPath: () => [0] }, tf: { setNodes: mocks.setNodes } }),
  useReadOnly: () => mocks.readOnly,
  withHOC: (_provider: unknown, Component: unknown) => Component,
}))
vi.mock('./figure-caption', () => ({
  // The real caption needs a Plate editor; a plain field with the same props stands in.
  FigureCaption: ({ value, onValueChange, readOnly, name, placeholder = 'Add a caption' }: { value: string; onValueChange: (text: string) => void; readOnly: boolean; name: string; placeholder?: string }) => (
    <input aria-label={name} value={value} readOnly={readOnly} placeholder={placeholder} onChange={(event) => onValueChange(event.target.value)} />
  ),
}))
vi.mock('./resize-handle', async () => {
  const React = await import('react')
  return {
    mediaResizeHandleVariants: () => '',
    Resizable: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    ResizeHandle: () => null,
  }
})
vi.mock('@/lib/drawing', () => ({
  DEFAULT_DRAWING_INK: '#111111',
  DRAWING_BOARD: { w: 800, h: 600 },
  advanceStrokeIdCounter: vi.fn(),
  sanitizeStrokes: (value: unknown) => Array.isArray(value) ? value : [],
  renderDrawingSvg: () => ({ svg: '<svg aria-label="Drawing preview" />' }),
}))
vi.mock('drawesome', async () => {
  const React = await import('react')
  return { Draw: React.forwardRef((props: any, ref) => {
    const [strokes, setStrokes] = React.useState(props.initialStrokes)
    React.useImperativeHandle(ref, () => ({ getStrokes: () => strokes, setStrokes }), [strokes])
    const onChange = React.useRef(props.onChange)
    onChange.current = props.onChange
    React.useEffect(() => { onChange.current(strokes) }, [strokes])
    return <div data-testid="drawing-canvas" data-shortcuts={props.shortcuts}>
      <span>{strokes.length} strokes</span>
      <button onClick={() => setStrokes([...strokes, { id: 2 }])}>Draw</button>
    </div>
  }) }
})

afterEach(() => { vi.unstubAllGlobals(); mocks.readOnly = false; mocks.setNodes.mockClear() })
const props = (strokes: unknown[]) => ({ element: { id: 'drawing', type: 'drawing', strokes, children: [{ text: '' }] } }) as any

describe('DrawingElement', () => {
  it('scopes shape fills to the drawing without inserting arbitrary CSS', () => {
    const drawing = props([])
    drawing.element.shapes = [{ fill: '#dbeafe' }, { fill: '#dbeafe' }, { fill: '"]{}body{display:none}' }]
    const { container } = render(<DrawingElement {...drawing} />, { container: document.createElement('div') })
    const css = container.querySelector('style')?.textContent
    expect(css).toContain('@scope')
    expect(css?.match(/#dbeafe/g)).toHaveLength(1)
    expect(css).not.toContain('body')
    expect(mocks.setNodes).not.toHaveBeenCalled()
  })

  it('updates the canvas after Plate undo without writing the old strokes back', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const { rerender } = render(<DrawingElement {...props([{ id: 1 }])} />)
    // At rest the block is the drawing itself; the canvas and tools mount on request.
    expect(screen.queryByTestId('drawing-canvas')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit drawing' }))
    await screen.findByText('1 strokes')
    expect(mocks.setNodes).not.toHaveBeenCalled()
    rerender(<DrawingElement {...props([])} />)
    await waitFor(() => expect(screen.getByText('0 strokes')).toBeInTheDocument())
    expect(mocks.setNodes).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Draw' }))
    expect(mocks.setNodes).toHaveBeenCalledWith({ strokes: [{ id: 2 }] }, { at: [0] })
    expect(screen.getByTestId('drawing-canvas')).toHaveAttribute('data-shortcuts', 'false')
  })

  it('renders an inert preview and caption when the editor is read-only', () => {
    mocks.readOnly = true
    render(<DrawingElement {...props([])} />)
    expect(screen.queryByTestId('drawing-canvas')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Drawing preview')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Add a figure caption…')).toHaveAttribute('readonly')
  })
})

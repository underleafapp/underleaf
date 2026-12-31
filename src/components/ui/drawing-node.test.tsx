import * as React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DrawingElement } from './drawing-node'

const mocks = vi.hoisted(() => ({ readOnly: false, setNodes: vi.fn(), findPath: vi.fn((_node: unknown) => [0]) }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useEditorRef: () => ({ api: { findPath: mocks.findPath, node: () => [mocks.findPath.mock.lastCall?.[0]] }, tf: { setNodes: mocks.setNodes } }),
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
vi.mock('@underleaf/document-export/drawing', async (importOriginal) => ({
  ...await importOriginal<typeof import('@underleaf/document-export/drawing')>(),
  advanceStrokeIdCounter: vi.fn(),
  sanitizeStrokes: (value: unknown) => Array.isArray(value) ? value : [],
  renderDrawingSvg: (_: unknown, board: { h: number }) => ({ svg: `<svg aria-label="Drawing preview" height="${board.h}" />` }),
}))
vi.mock('drawesome', async () => {
  const React = await import('react')
  return { Draw: React.forwardRef((props: any, ref) => {
    const [strokes, setStrokes] = React.useState(props.initialStrokes)
    React.useImperativeHandle(ref, () => ({ getStrokes: () => strokes, setStrokes }), [strokes])
    const onChange = React.useRef(props.onChange)
    onChange.current = props.onChange
    React.useEffect(() => { onChange.current(strokes) }, [strokes])
    return <div data-testid="drawing-canvas" data-height={props.board.h} data-shortcuts={props.shortcuts}>
      <span>{strokes.length} strokes</span>
      <button onClick={() => setStrokes([...strokes, { id: 2 }])}>Draw</button>
    </div>
  }) }
})

afterEach(() => { vi.unstubAllGlobals(); mocks.readOnly = false; mocks.setNodes.mockClear() })
const props = (strokes: unknown[]) => ({ element: { id: 'drawing', type: 'drawing', strokes, children: [{ text: '' }] } }) as any

describe('DrawingElement', () => {
  it('previews a scaled drag and saves only once on release', () => {
    render(<DrawingElement {...props([])} />)
    const handle = screen.getByRole('slider', { name: 'Drawing height' })
    handle.setPointerCapture = vi.fn()
    vi.spyOn(handle.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 300))
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 300 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 250 })
    expect(screen.getByLabelText('Drawing preview')).toHaveAttribute('height', '500')
    expect(mocks.setNodes).not.toHaveBeenCalled()
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 250 })
    expect(mocks.setNodes).toHaveBeenCalledExactlyOnceWith({ boardHeight: 500 }, { at: [0] })
  })

  it('changes the board height without rewriting strokes and uses it in both views', async () => {
    const drawing = props([])
    const { rerender } = render(<DrawingElement {...drawing} />)
    const handle = screen.getByRole('slider', { name: 'Drawing height' })
    expect(handle).toHaveAttribute('aria-valuenow', '600')
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(mocks.setNodes).toHaveBeenCalledWith({ boardHeight: 610 }, { at: [0] })
    rerender(<DrawingElement {...drawing} element={{ ...drawing.element, boardHeight: 610 }} />)
    expect(screen.getByLabelText('Drawing preview')).toHaveAttribute('height', '610')
    fireEvent.click(screen.getByRole('button', { name: 'Start drawing' }))
    expect(await screen.findByTestId('drawing-canvas')).toHaveAttribute('data-height', '610')
  })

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
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByTestId('drawing-canvas')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Drawing preview')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Add a figure caption…')).toHaveAttribute('readonly')
  })
})

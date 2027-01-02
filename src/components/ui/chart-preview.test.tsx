import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChartPreview, readChartData } from './chart-preview'
import { ChartElement } from './chart-node'

const mocks = vi.hoisted(() => ({ setNodes: vi.fn(), findPath: vi.fn((_node: unknown) => [0]), readOnly: false }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useEditorRef: () => ({ api: { findPath: mocks.findPath, node: () => [mocks.findPath.mock.lastCall?.[0]] }, tf: { setNodes: mocks.setNodes } }),
  useReadOnly: () => mocks.readOnly,
  useSelected: () => false,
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

describe('chart editor and preview', () => {
  beforeEach(() => { mocks.readOnly = false; mocks.setNodes.mockClear() })
  it('honors the editor read-only state for native inputs', () => {
    mocks.readOnly = true
    mocks.setNodes.mockClear()
    render(<ChartElement {...({ element: { id: 'chart', type: 'barchart', labels: ['A'], datasets: [], children: [{ text: '' }] } } as any)} />)
    expect(screen.queryByRole('button', { name: 'Edit chart data' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Chart caption')).toHaveAttribute('readonly')
    fireEvent.change(screen.getByLabelText('Chart caption'), { target: { value: 'Changed' } })
    expect(mocks.setNodes).not.toHaveBeenCalled()
    mocks.readOnly = false
  })
  it('draws the shared SVG with a text alternative listing every value', () => {
    const { container } = render(<ChartPreview element={{ labels: ['Profit', 'Loss', 'Zero'], datasets: [{ label: 'Net', data: [10, -10, 0], color: '#123456' }] }} />)
    expect(screen.getByRole('img', { name: 'Bar chart; Net: Profit 10, Loss -10, Zero 0' })).toBeInTheDocument()
    // Bars are rounded paths; the zero bar is not drawn.
    const bars = [...container.querySelectorAll('path[fill="#123456"]')]
    expect(bars).toHaveLength(2)
  })

  it('renders every chart kind', () => {
    for (const chartType of ['line', 'area', 'pie', 'donut', 'horizontalBar', 'stackedBar', 'scatter']) {
      const { container, unmount } = render(<ChartPreview element={{ chartType, labels: ['A', 'B'], datasets: [{ label: 'S', data: [3, 4] }] }} />)
      expect(container.querySelector('svg')).not.toBeNull()
      unmount()
    }
  })

  it('handles empty and incomplete series without fabricated sales data', () => {
    expect(readChartData({})).toEqual({ labels: [], datasets: [] })
    expect(readChartData({ labels: ['A', 'B'], datasets: [{ data: [4], color: '#fff' }] }).datasets[0]).toEqual({ label: 'Series', data: [4, 0], color: '#fff' })
  })

  it('keeps bar geometry finite for extreme valid numbers', () => {
    const { container } = render(<ChartPreview element={{ labels: ['A', 'B'], datasets: [{ data: [Number.MAX_VALUE, -Number.MAX_VALUE] }] }} />)
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  })

  it('preserves series colors and metadata when editing categories', () => {
    render(<ChartElement {...({ element: { id: 'chart', type: 'barchart', labels: ['A'], datasets: [{ label: 'Net', data: [2], color: '#123456', custom: 'kept' }], children: [{ text: '' }] } } as any)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit chart data' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Category 1' }), { target: { value: 'B' } })
    expect(mocks.setNodes).toHaveBeenLastCalledWith({ labels: ['B'], datasets: [{ label: 'Net', data: [2], color: '#123456', custom: 'kept' }] }, { at: [0] })
  })

  it('keeps explicit points with the surviving scatter series', () => {
    const first = { label: 'First', data: [1], points: [[2, 3]] }
    const second = { label: 'Second', data: [1], points: [[4, 5]] }
    render(<ChartElement {...({ element: { id: 'chart', type: 'barchart', chartType: 'scatter', labels: ['A'], datasets: [first, second], children: [{ text: '' }] } } as any)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit chart data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove series 1' }))
    expect(mocks.setNodes).toHaveBeenLastCalledWith({ labels: ['A'], datasets: [{ ...second, data: [5] }] }, { at: [0] })
    const point = screen.getByLabelText('Second, A')
    expect(point).toHaveValue('5')
    fireEvent.change(point, { target: { value: '9' } })
    expect(mocks.setNodes.mock.lastCall?.[0].datasets[1]).toEqual({ label: 'Second', data: [9], points: [[4, 9]] })
  })

  it('allows an empty chart to acquire its first series', () => {
    render(<ChartElement {...({ element: { id: 'chart', type: 'barchart', labels: ['A'], datasets: [], children: [{ text: '' }] } } as any)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit chart data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add series' }))
    expect(mocks.setNodes).toHaveBeenLastCalledWith({ labels: ['A'], datasets: [{ label: 'Series 1', data: [0] }] }, { at: [0] })
  })
})

it('B71/B72: editor chart honors visible values and configured rounding', () => {
  const { container } = render(<ChartElement {...({ element: { id: 'chart2', type: 'barchart', labels: ['Profit', 'Loss'], datasets: [{ label: 'Net', data: [4, -2] }], showValues: true, barRadius: 14, children: [{ text: '' }] } } as any)} />)
  const texts = [...container.querySelectorAll('text')].map((node) => node.textContent)
  expect(texts).toContain('-2')
  expect(texts.filter((text) => text === '4').length).toBeGreaterThanOrEqual(1)
  // Rounded bars (the document's palette colors them, as in print).
  expect([...container.querySelectorAll('path')].some((path) => path.getAttribute('d')?.includes('Q'))).toBe(true)
})

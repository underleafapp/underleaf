import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChartPreview, readChartData } from './chart-preview'
import { ChartElement } from './chart-node'

const mocks = vi.hoisted(() => ({ setNodes: vi.fn(), findPath: vi.fn(() => [0]), readOnly: false }))
vi.mock('platejs/react', () => ({
  PlateElement: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useEditorRef: () => ({ api: { findPath: mocks.findPath }, tf: { setNodes: mocks.setNodes } }),
  useReadOnly: () => mocks.readOnly,
  withHOC: (_provider: unknown, Component: unknown) => Component,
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
    expect(screen.queryByRole('button', { name: 'Edit Data' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Chart caption')).toHaveAttribute('readonly')
    fireEvent.change(screen.getByLabelText('Chart caption'), { target: { value: 'Changed' } })
    expect(mocks.setNodes).not.toHaveBeenCalled()
    mocks.readOnly = false
  })
  it('anchors negative values below zero and does not invent nonzero bars for zero', () => {
    render(<ChartPreview labels={['Profit', 'Loss', 'Zero']} datasets={[{ label: 'Net', data: [10, -10, 0], color: '#123456' }]} />)
    expect(screen.getByRole('img', { name: 'Net, Profit: 10' })).toHaveStyle({ top: '0%', height: '50%', backgroundColor: '#123456' })
    expect(screen.getByRole('img', { name: 'Net, Loss: -10' })).toHaveStyle({ top: '50%', height: '50%' })
    expect(screen.getByRole('img', { name: 'Net, Zero: 0' })).toHaveStyle({ height: '0%' })
  })

  it('handles empty and incomplete series without fabricated sales data', () => {
    expect(readChartData({})).toEqual({ labels: [], datasets: [] })
    expect(readChartData({ labels: ['A', 'B'], datasets: [{ data: [4], color: '#fff' }] }).datasets[0]).toEqual({ label: 'Series', data: [4, 0], color: '#fff' })
  })

  it('keeps bar geometry finite for extreme valid numbers', () => {
    render(<ChartPreview labels={['A', 'B']} datasets={[{ data: [Number.MAX_VALUE, -Number.MAX_VALUE] }]} />)
    for (const bar of screen.getAllByRole('img')) expect(bar).toHaveStyle({ height: '50%' })
  })

  it('preserves series colors and metadata when editing categories', () => {
    render(<ChartElement {...({ element: { id: 'chart', type: 'barchart', labels: ['A'], datasets: [{ label: 'Net', data: [2], color: '#123456', custom: 'kept' }], children: [{ text: '' }] } } as any)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Data' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Category 1' }), { target: { value: 'B' } })
    expect(mocks.setNodes).toHaveBeenLastCalledWith({ labels: ['B'], datasets: [{ label: 'Net', data: [2], color: '#123456', custom: 'kept' }] }, { at: [0] })
  })

  it('allows an empty chart to acquire its first series', () => {
    render(<ChartElement {...({ element: { id: 'chart', type: 'barchart', labels: ['A'], datasets: [], children: [{ text: '' }] } } as any)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add series' }))
    expect(mocks.setNodes).toHaveBeenLastCalledWith({ labels: ['A'], datasets: [{ label: 'Series 1', data: [0] }] }, { at: [0] })
  })
})

it('B71/B72: editor chart honors visible values and configured rounding', () => {
  render(<ChartElement {...({ element: { id: 'chart', type: 'barchart', labels: ['Profit', 'Loss'], datasets: [{ label: 'Net', data: [4, -2] }], showValues: true, barRadius: 14, children: [{ text: '' }] } } as any)} />)
  expect(screen.getByText('4')).toBeVisible()
  expect(screen.getByText('-2')).toBeVisible()
  expect(screen.getByRole('img', { name: 'Net, Profit: 4' })).toHaveStyle({ borderRadius: '14px' })
})

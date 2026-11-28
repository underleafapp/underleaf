import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { createPlateEditor, EventEditorStore, Plate, PlateContent } from 'platejs/react'
import { FootnoteReferencePlugin, FootnoteDefinitionPlugin } from '@platejs/footnote/react'
import { FootnoteDefinitionElement, FootnoteReferenceElement } from './footnote-node'
import { ListKit } from '@/components/editor/plugins/list-kit'
import { TableKit } from '@/components/editor/plugins/table-kit'
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit'
import { DndPlugin } from '@platejs/dnd'
import { insertBlock } from '@/components/editor/transforms'
import { PlaceholderPlugin, ImagePlugin } from '@platejs/media/react'
const p = (id: string, text = '') => ({ id, type: 'p', children: [{ text }] })

it.each([1, 2])('B18: Enter on a backlink handles %i footnote references', async count => {
  const editor = createPlateEditor({ plugins: [FootnoteReferencePlugin.withComponent(FootnoteReferenceElement), FootnoteDefinitionPlugin.withComponent(FootnoteDefinitionElement)], value: [
    { id: 'p', type: 'p', children: Array.from({ length: count }, (_, index) => ({ id: `ref-${index}`, type: 'footnoteReference', identifier: '1', children: [{ text: '' }] })) },
    { id: 'def', type: 'footnoteDefinition', identifier: '1', children: [p('note', 'Note')] },
  ] })
  const focus = vi.spyOn(editor.getTransforms(FootnoteReferencePlugin).footnote, 'focusReference')
  render(<Plate editor={editor}><PlateContent /></Plate>)
  const button = screen.getByRole('button', { name: 'Back to reference 1' })
  act(() => button.focus())
  await userEvent.keyboard('{Enter}')
  if (count === 1) expect(focus).toHaveBeenCalledWith({ identifier: '1' })
  else {
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(focus).not.toHaveBeenCalled()
  }
})

it('B19: a task checkbox has the task text as its accessible name', () => {
  const editor = createPlateEditor({ plugins: ListKit, value: [{ ...p('task', 'Ship report'), listStyleType: 'todo', indent: 1, checked: false }] })
  render(<Plate editor={editor}><PlateContent /></Plate>)
  const checkbox = screen.getByRole('checkbox', { name: 'Ship report' })
  fireEvent.click(checkbox)
  expect(editor.children[0].checked).toBe(true)
})

it('B29/B30: row controls are named and excluded from the accessible cell grid', () => {
  const editor = createPlateEditor({ plugins: [DndPlugin, ...TableKit], value: [{ id: 't', type: 'table', children: [{ id: 'row', type: 'tr', children: [{ id: 'cell', type: 'td', children: [p('content', 'Cell')] }] }] }] })
  render(<PlateDndProvider><Plate editor={editor}><PlateContent /></Plate></PlateDndProvider>)
  expect(screen.getByRole('button', { name: 'Move table row' })).toBeInTheDocument()
  expect(screen.getAllByRole('cell')).toHaveLength(1)
})

it.each([{ colSpan: 2, rowSpan: 2 }, { attributes: { colspan: '2', rowspan: '2' } }])('B27/B28/B31: table cells render spans and imported styles for %j', spans => {
  const editor = createPlateEditor({ plugins: [DndPlugin, ...TableKit], value: [{ id: 'table', type: 'table', children: [
    { id: 'row-a', type: 'tr', children: [
      { id: 'merged', type: 'td', ...spans, align: 'right', background: 'rgb(0, 0, 255)', borders: { top: { size: 3, color: 'red' } }, children: [p('a', 'Merged')] },
      { id: 'last', type: 'td', children: [p('b', 'Third')] },
    ] },
    { id: 'row-b', type: 'tr', children: [{ id: 'bottom', type: 'td', children: [p('c', 'Bottom')] }] },
  ] }] })
  render(<PlateDndProvider><Plate editor={editor}><PlateContent /></Plate></PlateDndProvider>)
  const cell = screen.getByRole('cell', { name: 'Merged' })
  expect(cell).toHaveAttribute('colspan', '2')
  expect(cell).toHaveAttribute('rowspan', '2')
  expect((cell as HTMLElement).style.borderTop).toBe('3px solid red')
  expect((cell as HTMLElement).style.textAlign).toBe('right')
})

it('B03: slash-image insertion creates an editable placeholder without a browser prompt', () => {
  const editor = createPlateEditor({ plugins: [ImagePlugin, PlaceholderPlugin], value: [p('start')] })
  const prompt = vi.spyOn(window, 'prompt').mockImplementation(() => { throw new Error('Unsupported prompt') })
  editor.tf.select({ path: [0, 0], offset: 0 })
  insertBlock(editor, 'img')
  expect(prompt).not.toHaveBeenCalled()
  expect(editor.children.some(node => node.type === 'placeholder' && node.mediaType === 'img')).toBe(true)
})

it('B23: all column presets and deletion have accessible names', async () => {
  const { ColumnKit } = await import('@/components/editor/plugins/column-kit')
  const editor = createPlateEditor({ plugins: [DndPlugin, ...ColumnKit], value: [{ id: 'group', type: 'column_group', children: [{ id: 'column', type: 'column', width: '100%', children: [p('content', 'Text')] }] }] })
  editor.tf.select({ path: [0, 0, 0, 0], offset: 0 })
  const { container } = render(<PlateDndProvider><Plate editor={editor}><PlateContent /></Plate></PlateDndProvider>)
  act(() => { EventEditorStore.set('last', editor.id); editor.tf.select(editor.selection!) })
  for (const name of ['Two equal columns', 'Three equal columns', 'Wide left column', 'Wide right column', 'Wide center column', 'Delete columns']) {
    expect(await screen.findByRole('button', { name })).toBeInTheDocument()
  }
  await userEvent.click(screen.getByRole('button', { name: 'Two equal columns' }))
  expect(editor.children[0].children).toHaveLength(2)
  expect(editor.api.string([0])).toContain('Text')
})

it('B04: selected image has an accessible delete action', async () => {
  const { ImageElement } = await import('./media-image-node')
  const editor = createPlateEditor({ plugins: [DndPlugin, ImagePlugin.withComponent(ImageElement)], value: [{ id: 'image', type: 'img', url: 'https://example.com/image.png', children: [{ text: '' }] }, p('after', 'After')] })
  editor.tf.select({ path: [0, 0], offset: 0 })
  const { container } = render(<PlateDndProvider><Plate editor={editor}><PlateContent /></Plate></PlateDndProvider>)
  act(() => { EventEditorStore.set('last', editor.id); editor.tf.select(editor.selection!) })
  const button = await screen.findByRole('button', { name: 'Delete media' })
  await userEvent.click(button)
  expect(editor.children.some(node => node.type === 'img')).toBe(false)
  expect(editor.api.string([0])).toBe('After')
})

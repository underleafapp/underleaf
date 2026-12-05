import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { createPlateEditor, Plate, PlateContent } from 'platejs/react'
import { DndPlugin } from '@platejs/dnd'
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit'
import { MediaKit } from '@/components/editor/plugins/media-kit'
import { DateKit } from '@/components/editor/plugins/date-kit'
import { ToggleKit } from '@/components/editor/plugins/toggle-kit'
import { BaseLinkPlugin } from '@platejs/link'
import { LinkPlugin, triggerFloatingLinkEdit } from '@platejs/link/react'
import { LinkElement } from './link-node'
import { LinkFloatingToolbar } from './link-toolbar'

const p = (id: string, text = '') => ({ id, type: 'p', children: [{ text }] })
function setup(value: any[], plugins: any[], readOnly = false) {
  const editor = createPlateEditor({ plugins: [DndPlugin, ...plugins], value })
  render(<PlateDndProvider><Plate editor={editor} readOnly={readOnly}><PlateContent /></Plate></PlateDndProvider>)
  return editor
}
it('B62: choosing a date commits and closes the calendar', async () => {
  const editor = setup([{ id: 'p', type: 'p', children: [{ id: 'date', type: 'date', date: '2026-10-02', children: [{ text: '' }] }] }], DateKit)
  await userEvent.click(screen.getByRole('button'))
  // The calendar is loaded on first open; under a full parallel run that can take more than the default second.
  const day = await screen.findByRole('gridcell', { name: '6', exact: true }, { timeout: 10_000 })
  await userEvent.click(day)
  expect(editor.children[0].children[1]).toMatchObject({ type: 'date', date: '2026-10-06' })
  expect(screen.queryByRole('dialog')).toBeNull()
})
it('B63: toggle exposes its title and expansion state to keyboard users', async () => {
  setup([{ id: 'toggle', type: 'toggle', children: [{ text: 'Details' }] }, { ...p('child', 'Child'), indent: 1 }], ToggleKit)
  const button = screen.getByRole('button', { name: 'Expand Details' })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  button.focus()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: 'Collapse Details' })).toHaveAttribute('aria-expanded', 'true')
})
it('B66: an unsupported embed retains an actionable fallback link', () => {
  setup([{ id: 'embed', type: 'media_embed', url: 'https://example.com/audit', children: [{ text: '' }] }], MediaKit)
  expect(screen.getByRole('link', { name: /Open embedded media/ })).toHaveAttribute('href', 'https://example.com/audit')
})
it('B70: a broken image displays an error while preserving its editable node', () => {
  const editor = setup([{ id: 'image', type: 'img', url: '/broken.png', alt: 'Fixture', children: [{ text: '' }] }], MediaKit)
  fireEvent.error(screen.getByRole('img', { name: 'Fixture' }))
  expect(screen.getByRole('status')).toHaveTextContent('Image unavailable: Fixture')
  expect(editor.children[0]).toMatchObject({ id: 'image', url: '/broken.png' })
})
it('B68: image placeholders offer a native keyboard button', async () => {
  setup([{ id: 'placeholder', type: 'placeholder', mediaType: 'img', children: [{ text: '' }] }], MediaKit)
  const button = await screen.findByRole('button', { name: 'Add an image' })
  expect(button.tagName).toBe('BUTTON')
})
it('B90/B91: file captions have their own focus target and download uses native link semantics', () => {
  setup([{ id: 'file', type: 'file', url: '/audit.txt', name: 'audit.txt', caption: [{ text: 'Caption' }], children: [{ text: '' }] }], MediaKit)
  const link = screen.getByRole('link', { name: 'audit.txt' })
  expect(link).toHaveAttribute('download', 'audit.txt')
  expect(screen.getByPlaceholderText('Write a caption…').closest('a')).toBeNull()
})
it('B64/B65: link removal is named and invalid submissions explain what failed', async () => {
  const editor = createPlateEditor({ plugins: [LinkPlugin.withComponent(LinkElement)], value: [{ id: 'p', type: 'p', children: [{ text: '' }, { id: 'link', type: 'a', url: 'https://example.com', children: [{ text: 'Example' }] }, { text: '' }] }] })
  editor.tf.select({ path: [0, 1, 0], offset: 2 })
  render(<Plate editor={editor}><PlateContent /><LinkFloatingToolbar /></Plate>)
  act(() => { triggerFloatingLinkEdit(editor) })
  const edit = await screen.findByRole('button', { name: 'Edit link' })
  expect(screen.getByRole('button', { name: 'Remove link' })).toBeInTheDocument()
  await userEvent.click(edit)
  const input = await screen.findByRole('textbox', { name: 'Link URL' })
  await userEvent.clear(input)
  await userEvent.type(input, 'javascript:alert(1)')
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid link')
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(editor.children[0].children[1]).toMatchObject({ url: 'https://example.com' })
})

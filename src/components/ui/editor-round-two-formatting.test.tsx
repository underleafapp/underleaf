import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createPlateEditor, Plate, PlateContent } from 'platejs/react'
import { FontKit } from '@/components/editor/plugins/font-kit'
import { AlignKit } from '@/components/editor/plugins/align-kit'
import { FontSizeRow } from './font-size-row'
import { AlignToolbarButton } from './align-toolbar-button'
import { ColorDropdownMenuItems } from './font-color-toolbar-button'
import { Toolbar } from './toolbar'
import { DropdownMenu, DropdownMenuContent } from './dropdown-menu'

function setup(type = 'p', size?: string) {
  const editor = createPlateEditor({ plugins: [...FontKit, ...AlignKit], value: [{ id: 'probe', type, children: [{ text: 'Probe', ...(size ? { fontSize: size } : {}) }] }] })
  editor.tf.select({ anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 5 } })
  vi.spyOn(editor.tf, 'focus').mockImplementation(() => editor)
  render(<Plate editor={editor}><Toolbar><FontSizeRow /><AlignToolbarButton /></Toolbar><PlateContent /></Plate>)
  return editor
}
it('B53: font-size input exposes textbox semantics and an accessible name', () => {
  setup()
  expect(screen.getByRole('textbox', { name: 'Font size in points' })).toHaveAttribute('inputmode', 'decimal')
})
it('B54: fractional font sizes survive a commit', () => {
  const editor = setup()
  const input = screen.getByRole('textbox', { name: 'Font size in points' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: '12.5' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(editor.children[0].children[0]).toMatchObject({ fontSize: '12.5pt' })
})
it.each(['-5', '0', '101', '12garbage', 'Infinity'])('B55: invalid font size %s does not change content', value => {
  const editor = setup('p', '16px')
  const input = screen.getByRole('textbox', { name: 'Font size in points' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(editor.children[0].children[0]).toMatchObject({ fontSize: '16px' })
})
it.each([['1pt', 'Decrease font size'], ['96pt', 'Increase font size']])('B56: stepping past %s stays within supported sizes', (size, button) => {
  const editor = setup('p', size)
  fireEvent.click(screen.getByRole('button', { name: button }))
  expect(editor.children[0].children[0]).toMatchObject({ fontSize: size })
})
it.each([['p', '11 pt'], ['h1', '17 pt'], ['h2', '14 pt'], ['h6', '10 pt']])('B57: %s displays the size the document gives it', (type, size) => {
  setup(type)
  expect(screen.getByRole('textbox', { name: 'Font size in points' })).toHaveValue(size)
})
it('steps one point from the size on the page, and Reset gives the document its size back', async () => {
  const editor = setup('h1')
  fireEvent.click(screen.getByRole('button', { name: 'Increase font size' }))
  expect(editor.children[0].children[0]).toMatchObject({ fontSize: '18pt' })
  fireEvent.click(await screen.findByRole('button', { name: 'Reset' }))
  expect(editor.children[0].children[0]).not.toHaveProperty('fontSize')
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull())
})
it('B58/B59: alignment choices are named and default left is checked', () => {
  setup()
  fireEvent.click(screen.getByRole('button', { name: 'Align' }))
  expect(screen.getByRole('menuitemradio', { name: 'Align left' })).toHaveAttribute('aria-checked', 'true')
  for (const alignment of ['center', 'right', 'justify']) expect(screen.getByRole('menuitemradio', { name: `Align ${alignment}` })).toBeInTheDocument()
})
it('B60/B61: color swatches are named without nested interactive tooltip triggers', () => {
  render(<DropdownMenu open><DropdownMenuContent><ColorDropdownMenuItems colors={[{ name: 'Red', value: '#ff0000', isBrightColor: false }]} updateColor={vi.fn()} /></DropdownMenuContent></DropdownMenu>)
  expect(screen.getByRole('menuitem', { name: 'Red' })).toBeInTheDocument()
  expect(document.querySelector('button [role="menuitem"]')).toBeNull()
})

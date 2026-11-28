import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createPlateEditor, Plate, PlateContent } from 'platejs/react'
import { FontKit } from '@/components/editor/plugins/font-kit'
import { AlignKit } from '@/components/editor/plugins/align-kit'
import { FontSizeToolbarButton } from './font-size-toolbar-button'
import { AlignToolbarButton } from './align-toolbar-button'
import { ColorDropdownMenuItems } from './font-color-toolbar-button'
import { Toolbar } from './toolbar'
import { DropdownMenu, DropdownMenuContent } from './plate/dropdown-menu'

function setup(type = 'p', size?: string) {
  const editor = createPlateEditor({ plugins: [...FontKit, ...AlignKit], value: [{ id: 'probe', type, children: [{ text: 'Probe', ...(size ? { fontSize: size } : {}) }] }] })
  editor.tf.select({ anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 5 } })
  vi.spyOn(editor.tf, 'focus').mockImplementation(() => editor)
  render(<Plate editor={editor}><Toolbar><FontSizeToolbarButton /><AlignToolbarButton /></Toolbar><PlateContent /></Plate>)
  return editor
}
it('B53: font-size input exposes textbox semantics and an accessible name', () => {
  setup()
  expect(screen.getByRole('textbox', { name: 'Font size in pixels' })).toHaveAttribute('inputmode', 'decimal')
})
it('B54: fractional font sizes survive a commit', () => {
  const editor = setup()
  const input = screen.getByRole('textbox', { name: 'Font size in pixels' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: '12.5' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(editor.children[0].children[0]).toMatchObject({ fontSize: '12.5px' })
})
it.each(['-5', '0', '101', '12garbage', 'Infinity'])('B55: invalid font size %s does not change content', value => {
  const editor = setup('p', '16px')
  const input = screen.getByRole('textbox', { name: 'Font size in pixels' })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(editor.children[0].children[0]).toMatchObject({ fontSize: '16px' })
})
it.each([['1px', 'Decrease font size'], ['100px', 'Increase font size']])('B56: stepping past %s stays within supported sizes', (size, button) => {
  const editor = setup('p', size)
  fireEvent.click(screen.getByRole('button', { name: button }))
  expect(editor.children[0].children[0]).toMatchObject({ fontSize: size })
})
it.each([['h4', '18'], ['h5', '16'], ['h6', '14']])('B57: %s displays its actual default size', (type, size) => {
  setup(type)
  expect(screen.getByRole('textbox', { name: 'Font size in pixels' })).toHaveValue(size)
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

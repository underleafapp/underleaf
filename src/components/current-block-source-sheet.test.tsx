import { fireEvent, render, screen } from '@testing-library/react'
import { createPlateEditor } from 'platejs/react'
import { describe, expect, it, vi } from 'vitest'
import { CurrentBlockSourceSheet } from './current-block-source-sheet'

const paragraph = (id: string, text: string) => ({ id, type: 'p', children: [{ text }] })

function setup() {
  const editor = createPlateEditor({ value: [paragraph('a', 'First'), paragraph('b', 'Second')] })
  vi.spyOn(editor.tf, 'focus').mockImplementation(() => {})
  const onOpenChange = vi.fn()
  render(<CurrentBlockSourceSheet editor={editor} blockId="a" open onOpenChange={onOpenChange} />)
  fireEvent.change(screen.getByLabelText('Plate node JSON'), {
    target: { value: JSON.stringify(paragraph('a', 'Edited')) },
  })
  return { editor, onOpenChange }
}

describe('CurrentBlockSourceSheet', () => {
  it('finds a moved node by identity and preserves its siblings', () => {
    const { editor, onOpenChange } = setup()
    editor.tf.moveNodes({ at: [0], to: [1] })
    fireEvent.click(screen.getByRole('button', { name: 'Apply node' }))
    expect(editor.children).toMatchObject([paragraph('b', 'Second'), paragraph('a', 'Edited')])
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('refuses to replace a sibling after the selected node is deleted', () => {
    const { editor, onOpenChange } = setup()
    editor.tf.removeNodes({ at: [0] })
    fireEvent.click(screen.getByRole('button', { name: 'Apply node' }))
    expect(screen.getByRole('alert')).toHaveTextContent('removed')
    expect(editor.children).toMatchObject([paragraph('b', 'Second')])
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('refuses to overwrite content changed while the dialog was open', () => {
    const { editor } = setup()
    editor.tf.insertText(' changed', { at: { path: [0, 0], offset: 5 } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply node' }))
    expect(screen.getByRole('alert')).toHaveTextContent('changed while you were editing')
    expect(editor.children[0]).toMatchObject(paragraph('a', 'First changed'))
  })

  it('validates descendant ids against the rest of the document before mutation', () => {
    const { editor } = setup()
    fireEvent.change(screen.getByLabelText('Plate node JSON'), { target: { value: JSON.stringify({
      id: 'a', type: 'blockquote', children: [paragraph('b', 'Duplicate')],
    }) } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply node' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(editor.children).toMatchObject([paragraph('a', 'First'), paragraph('b', 'Second')])
  })

  it('undoes a replacement as one isolated history entry', () => {
    const { editor } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Apply node' }))
    editor.tf.undo()
    expect(editor.children).toMatchObject([paragraph('a', 'First'), paragraph('b', 'Second')])
  })
})

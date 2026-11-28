import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createPlateEditor, createPlatePlugin, Plate, PlateContent, PlateElement, type PlateElementProps } from 'platejs/react'
import { lazyEditorElement } from './lazy-element'

describe('deferred editor element rendering', () => {
  it.each([false, true])('preserves live text, IDs, and selection while loading (inline=%s)', async inline => {
    let finish!: (value: { default: typeof Loaded }) => void
    const Loaded = (props: PlateElementProps) => <PlateElement {...props} as={inline ? 'span' : 'div'}>{props.children}</PlateElement>
    const Deferred = lazyEditorElement(() => new Promise<{ default: typeof Loaded }>(resolve => { finish = resolve }))
    const plugin = createPlatePlugin({ key: 'widget', node: { isElement: true, isInline: inline } }).withComponent(Deferred)
    const widget = { id: 'widget-id', type: 'widget', children: [{ text: 'unchanged' }] }
    const editor = createPlateEditor({ plugins: [plugin], value: inline
      ? [{ id: 'paragraph', type: 'p', children: [{ text: 'before ' }, widget, { text: ' after' }] }]
      : [widget] })
    const view = render(<Plate editor={editor}><PlateContent /></Plate>)
    expect(view.container.querySelector('[aria-busy="true"]')?.tagName).toBe(inline ? 'SPAN' : 'DIV')
    expect(screen.getByText('unchanged')).toBeInTheDocument()
    act(() => {
      editor.tf.select({ path: inline ? [0, 1, 0] : [0, 0], offset: 3 })
      editor.tf.insertText('!')
    })
    const value = structuredClone(editor.children), selection = structuredClone(editor.selection)
    await act(async () => finish({ default: Loaded }))
    expect(screen.getByText('unc!hanged')).toBeInTheDocument()
    expect(editor.children).toEqual(value)
    expect(editor.selection).toEqual(selection)
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull()
  })
})

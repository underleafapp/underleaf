import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createPlateEditor, ParagraphPlugin, Plate, PlateContent } from 'platejs/react'
import { act } from 'react'
import { expect, it } from 'vitest'

import { WordCount } from './word-count'

const p = (id: string, text: string) => ({ id, type: 'p', children: [{ text }] })

it('counts the document, then the selected words of it, and opens the details', async () => {
  const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: [p('a', 'one two three'), p('b', 'four five'), p('c', 'six seven eight')] as never })
  render(<Plate editor={editor}><PlateContent /><WordCount /></Plate>)
  expect(screen.getByRole('button')).toHaveTextContent('8 words')
  // From "two" in the first paragraph to "six" in the last.
  act(() => editor.tf.select({ anchor: { path: [0, 0], offset: 4 }, focus: { path: [2, 0], offset: 3 } }))
  await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('5 of 8 words'))
  act(() => editor.tf.select({ anchor: { path: [1, 0], offset: 9 }, focus: { path: [1, 0], offset: 5 } }))
  await waitFor(() => expect(screen.getByRole('button')).toHaveTextContent('1 of 8 words'))
  fireEvent.click(screen.getByRole('button'))
  expect(await screen.findByText('Reading time')).toBeInTheDocument()
})

import { act, fireEvent, render, screen } from '@testing-library/react'
import { Plate, PlateContent, createPlateEditor } from 'platejs/react'
import { describe, expect, it, vi } from 'vitest'
import { MediaKit } from '@/components/editor/plugins/media-kit'

vi.mock('react-tweet', () => ({
  Tweet: () => null,
}))

describe('Caption and CaptionTextarea resilience', () => {
  it('renders an image with a string caption without throwing', () => {
    const editor = createPlateEditor({
      plugins: MediaKit,
      value: [
        {
          id: 'img-1',
          type: 'img',
          url: 'https://example.com/test.png',
          caption: 'My string caption',
          children: [{ text: '' }],
        },
      ],
    })

    expect(() => render(<Plate editor={editor}><PlateContent /></Plate>)).not.toThrow()
    const textarea = screen.getByPlaceholderText('Write a caption...') as HTMLTextAreaElement
    expect(textarea.value).toBe('My string caption')
  })

  it('renders an image with an empty string caption without throwing', () => {
    const editor = createPlateEditor({
      plugins: MediaKit,
      value: [
        {
          id: 'img-2',
          type: 'img',
          url: 'https://example.com/test.png',
          caption: '',
          children: [{ text: '' }],
        },
      ],
    })

    expect(() => render(<Plate editor={editor}><PlateContent /></Plate>)).not.toThrow()
    const figcaption = document.querySelector('figcaption')
    expect(figcaption).toHaveClass('hidden')
  })

  it('renders an image with an empty array caption without throwing', () => {
    const editor = createPlateEditor({
      plugins: MediaKit,
      value: [
        {
          id: 'img-3',
          type: 'img',
          url: 'https://example.com/test.png',
          caption: [],
          children: [{ text: '' }],
        },
      ],
    })

    expect(() => render(<Plate editor={editor}><PlateContent /></Plate>)).not.toThrow()
    const figcaption = document.querySelector('figcaption')
    expect(figcaption).toHaveClass('hidden')
  })

  it('renders an image with undefined caption without throwing', () => {
    const editor = createPlateEditor({
      plugins: MediaKit,
      value: [
        {
          id: 'img-4',
          type: 'img',
          url: 'https://example.com/test.png',
          children: [{ text: '' }],
        },
      ],
    })

    expect(() => render(<Plate editor={editor}><PlateContent /></Plate>)).not.toThrow()
    const figcaption = document.querySelector('figcaption')
    expect(figcaption).toHaveClass('hidden')
  })

  it('renders an image with canonical Plate text fragment caption', () => {
    const editor = createPlateEditor({
      plugins: MediaKit,
      value: [
        {
          id: 'img-5',
          type: 'img',
          url: 'https://example.com/test.png',
          caption: [{ text: 'Canonical caption' }],
          children: [{ text: '' }],
        },
      ],
    })

    render(<Plate editor={editor}><PlateContent /></Plate>)
    const textarea = screen.getByPlaceholderText('Write a caption...') as HTMLTextAreaElement
    expect(textarea.value).toBe('Canonical caption')
  })

  it('updates the editor caption when the user types into CaptionTextarea', () => {
    const editor = createPlateEditor({
      plugins: MediaKit,
      value: [
        {
          id: 'img-6',
          type: 'img',
          url: 'https://example.com/test.png',
          caption: [{ text: 'Old' }],
          children: [{ text: '' }],
        },
      ],
    })

    render(<Plate editor={editor}><PlateContent /></Plate>)
    const textarea = screen.getByPlaceholderText('Write a caption...') as HTMLTextAreaElement
    act(() => {
      fireEvent.change(textarea, { target: { value: 'Updated caption' } })
    })

    expect(textarea.value).toBe('Updated caption')
    expect(editor.children[0]).toMatchObject({
      caption: [{ text: 'Updated caption' }],
    })
  })
})

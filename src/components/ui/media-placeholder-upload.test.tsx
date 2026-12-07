import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createPlateEditor, Plate, PlateContent } from 'platejs/react'
import { PlaceholderPlugin } from '@platejs/media/react'
import { PlaceholderElement } from './media-placeholder-node'

const state = vi.hoisted(() => ({ files: [] as File[], upload: vi.fn() }))
vi.mock('@/lib/open-file-picker', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/open-file-picker')>()), openFilePicker: () => Promise.resolve(state.files) }))
vi.mock('@/lib/plate/use-upload-file', () => ({ useUploadFile: () => ({ uploadFile: state.upload, isUploading: false, progress: 0 }) }))
it('B69: each selected file starts once from its replacement placeholder', async () => {
  state.upload.mockClear()
  const editor = createPlateEditor({ plugins: [PlaceholderPlugin.withComponent(PlaceholderElement)], value: [{ id: 'picker', type: 'placeholder', mediaType: 'img', children: [{ text: '' }] }] })
  state.files = [new File(['one'], 'one.png', { type: 'image/png' }), new File(['two'], 'two.png', { type: 'image/png' })]
  render(<Plate editor={editor}><PlateContent /></Plate>)
  await act(async () => { fireEvent.click(screen.getByRole('button')) })
  await waitFor(() => expect(state.upload.mock.calls.map(([file]) => file.name).sort()).toEqual(['one.png', 'two.png']))
})

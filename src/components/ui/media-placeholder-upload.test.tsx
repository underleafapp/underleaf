import { act, render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createPlateEditor, Plate, PlateContent } from 'platejs/react'
import { PlaceholderPlugin } from '@platejs/media/react'
import { PlaceholderElement } from './media-placeholder-node'

const state = vi.hoisted(() => ({ callbacks: [] as any[], upload: vi.fn() }))
vi.mock('use-file-picker', () => ({ useFilePicker: (options: any) => { state.callbacks.push(options); return { openFilePicker: vi.fn() } } }))
vi.mock('@/lib/plate/use-upload-file', () => ({ useUploadFile: () => ({ uploadFile: state.upload, isUploading: false, progress: 0 }) }))
it('B69: each selected file starts once from its replacement placeholder', async () => {
  state.callbacks.length = 0
  state.upload.mockClear()
  const editor = createPlateEditor({ plugins: [PlaceholderPlugin.withComponent(PlaceholderElement)], value: [{ id: 'picker', type: 'placeholder', mediaType: 'img', children: [{ text: '' }] }] })
  render(<Plate editor={editor}><PlateContent /></Plate>)
  const files = [new File(['one'], 'one.png', { type: 'image/png' }), new File(['two'], 'two.png', { type: 'image/png' })]
  await act(async () => { state.callbacks[0].onFilesSelected({ plainFiles: files }) })
  await waitFor(() => expect(state.upload.mock.calls.map(([file]) => file.name).sort()).toEqual(['one.png', 'two.png']))
})

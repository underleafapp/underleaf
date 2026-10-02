import { createRef } from 'react'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HistoryPlugin } from 'platejs'
import { Plate, createPlateEditor } from 'platejs/react'
import { MediaKit } from '@/components/editor/plugins/media-kit'
import { DndKit, PlateDndProvider } from '@/components/editor/plugins/dnd-kit'
import * as uploadService from '@/lib/upload-service'
import { useUploadStore } from '@/lib/upload-store'
import { DocumentEditorCanvas } from './document-editor-canvas'

vi.mock('react-tweet', () => ({ Tweet: () => null }))

describe('canvas file drops', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    useUploadStore.setState({ uploads: {} })
  })

  it('uploads a file dropped in blank space and restores the finished image on redo', async () => {
    let finishUpload!: (result: uploadService.UploadResult) => void
    const upload = vi.spyOn(uploadService, 'uploadWithRetry').mockImplementation(() =>
      new Promise((resolve) => { finishUpload = resolve })
    )
    const editor = createPlateEditor({
      plugins: [HistoryPlugin, ...MediaKit, ...DndKit],
      value: [{ id: 'paragraph', type: 'p', children: [{ text: 'Before the image' }] }],
    })
    const { container } = render(
      <PlateDndProvider>
        <Plate editor={editor}>
          <DocumentEditorCanvas
            editor={editor}
            scrollContainerRef={createRef()}
            setScrollContainerRef={() => {}}
            showBlocksNav={false}
            onEditorPaste={() => {}}
          />
        </Plate>
      </PlateDndProvider>
    )
    const canvas = container.firstElementChild!
    const file = new File(['png'], 'photo.png', { type: 'image/png' })
    const dataTransfer = { files: [file], types: ['Files'], items: [], dropEffect: 'copy' }
    fireEvent.dragEnter(canvas, { dataTransfer })
    fireEvent.dragOver(canvas, { dataTransfer })
    fireEvent.drop(canvas, { dataTransfer })
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))

    await act(async () => {
      finishUpload({ url: '/api/uploads/photo', contentType: 'image/png', key: 'photo' })
    })
    await waitFor(() => expect(editor.children[1]).toMatchObject({ type: 'img', url: '/api/uploads/photo' }))
    expect(container.querySelector('img')?.src).toBe(`${window.location.origin}/api/uploads/photo`)
    act(() => editor.tf.undo())
    expect(editor.children).toHaveLength(1)
    act(() => editor.tf.redo())
    expect(editor.children[1]).toMatchObject({ type: 'img', url: '/api/uploads/photo' })
    expect(upload).toHaveBeenCalledTimes(1)
  })
})

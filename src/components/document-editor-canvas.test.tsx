import { createRef } from 'react'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HistoryPlugin } from 'platejs'
import { Plate, createPlateEditor } from 'platejs/react'
import { MediaKit } from '@/components/editor/plugins/media-kit'
import { DndKit, PlateDndProvider } from '@/components/editor/plugins/dnd-kit'
import * as uploadService from '@/lib/upload-service'
import { useUploadStore } from '@/lib/upload-store'
import { DocumentEditorCanvas } from '@/components/document-editor-canvas';
import { placePage } from '@/features/page-view/use-page-placement';

vi.mock('react-tweet', () => ({ Tweet: () => null }))

describe('canvas file drops', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    useUploadStore.setState({ uploads: {} })
  })

  it('uploads a file dropped in blank space and restores the finished image on redo', async () => {
    let finishUpload!: (result: uploadService.UploadResult) => void
    const upload = vi.spyOn(uploadService, 'uploadBlob').mockImplementation(() =>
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
            onEditorPaste={() => {}}
          />
        </Plate>
      </PlateDndProvider>
    )
    const canvas = container.querySelector('[data-underleaf-editor-scroll]')!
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

describe('placePage', () => {
  it('uses the chosen zoom and starts a page wider than the desk at its left edge', () => {
    expect(placePage(1600, 794, 0, 1.5)).toEqual({ zoom: 1.5, pageLeft: 205 })
    expect(placePage(1000, 794, 264, 2)).toEqual({ zoom: 2, pageLeft: 264 })
  })

  it('never fits a page above 100% without a chosen zoom', () => {
    expect(placePage(4000, 794, 0).zoom).toBe(1)
  })

  it('centers the page on a desk with nothing docked', () => {
    expect(placePage(1600, 794, 0)).toEqual({ zoom: 1, pageLeft: 403 })
  })

  it('centers the page on the full desk when the right panel is hidden and room allows', () => {
    expect(placePage(1600, 794, 264)).toEqual({ zoom: 1, pageLeft: 403 })
    expect(placePage(1440, 794, 264)).toEqual({ zoom: 1, pageLeft: 323 })
    expect(placePage(1144, 794, 264)).toEqual({ zoom: 1, pageLeft: 264 })
  })

  it('centers the page between the outline and the right panel when the right panel is docked', () => {
    // 1600 desk, 264 outline, 12 gutter: equal room on each side of the page.
    expect(placePage(1600, 794, 264, null, true)).toEqual({ zoom: 1, pageLeft: 529 })
    expect(placePage(1144, 794, 264, null, true)).toEqual({ zoom: 1, pageLeft: 301 })
  })

  it('scales the page down only when it cannot fit beside the outline', () => {
    const { zoom, pageLeft } = placePage(800, 794, 264)
    expect(pageLeft).toBe(264)
    expect(264 + 794 * zoom).toBeCloseTo(800 - 12)
  })

  it('keeps the page centered on the desk when the right panel is hidden at 1440px', () => {
    const { pageLeft } = placePage(1440, 794, 264, null, false)
    expect(pageLeft).toBe(323)
    expect(1440 - (pageLeft! + 794)).toBe(pageLeft)
  })
})

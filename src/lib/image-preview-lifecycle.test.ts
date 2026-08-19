import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Block } from "@/types/block"
import {
  blockPreviewUrls,
  isOwnedPreviewUrl,
  registerRetainedPreviewSource,
  releasePreviewUrl,
  releasePreviewUrls,
} from "./image-preview-lifecycle"

function imageBlock(id: string, preview: string): Block {
  return { id, type: "image", name: id, data: { preview } } as Block
}

describe("image preview lifecycle", () => {
  beforeEach(() => {
    vi.mocked(URL.revokeObjectURL).mockClear()
  })

  it("collects only owned blob previews", () => {
    const urls = blockPreviewUrls([
      imageBlock("one", "blob:preview-one"),
      imageBlock("two", "https://example.com/image.png"),
    ])
    expect(urls).toEqual(new Set(["blob:preview-one"]))
    expect(isOwnedPreviewUrl("data:image/png;base64,test")).toBe(false)
  })

  it("keeps a replaced preview alive while undo state retains it", () => {
    const retained = new Set(["blob:undo-preview"])
    const unregister = registerRetainedPreviewSource(() => retained)

    expect(releasePreviewUrl("blob:undo-preview")).toBe(false)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()

    retained.clear()
    expect(releasePreviewUrl("blob:undo-preview")).toBe(true)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:undo-preview")
    unregister()
  })

  it("revokes unique discarded previews exactly once and ignores durable URLs", () => {
    releasePreviewUrls([
      "blob:discarded-preview",
      "blob:discarded-preview",
      "https://example.com/durable.png",
      null,
    ])
    releasePreviewUrl("blob:discarded-preview")

    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:discarded-preview")
  })
})

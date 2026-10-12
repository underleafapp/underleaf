import { describe, expect, it, vi } from "vitest"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import type { AuthService } from "../auth/service"
import { captureDocumentAssets } from "./capture"

function documentWithImage(url: string): UnderleafDocument {
  return {
    version: 2,
    schemaRevision: 2,
    id: "capture-limit-test",
    title: "Capture limit test",
    content: [{ id: "image-node", type: "img", url, children: [{ text: "" }] }],
    variables: [],
    publishing: {},
    createdAt: "2026-10-11T00:00:00.000Z",
    updatedAt: "2026-10-11T00:00:00.000Z",
  } as UnderleafDocument
}

describe("captured data URL assets", () => {
  it("rejects an oversized embedded image before base64 decoding", async () => {
    const maxAssetBytes = 25 * 1024 * 1024
    const encoded = "A".repeat(Math.ceil((maxAssetBytes + 1) / 3) * 4)
    const image = `data:image/png;base64,${encoded}`
    const from = vi.spyOn(Buffer, "from")

    try {
      await expect(captureDocumentAssets(
        documentWithImage(image),
        { kind: "cloud", profile: "test-profile", documentId: "capture-limit-test" },
        { root: "/tmp", auth: {} as AuthService },
      )).rejects.toMatchObject({ code: "ASSET_MISSING" })
      expect(from).not.toHaveBeenCalled()
    } finally {
      from.mockRestore()
    }
  })

  it("accepts a valid image at the per-asset limit", async () => {
    const bytes = Buffer.alloc(25 * 1024 * 1024)
    const image = `data:image/png;base64,${bytes.toString("base64")}`
    const assets = await captureDocumentAssets(
      documentWithImage(image),
      { kind: "cloud", profile: "test-profile", documentId: "capture-limit-test" },
      { root: "/tmp", auth: {} as AuthService },
    )

    expect(assets).toHaveLength(1)
    expect(assets[0]?.bytes.byteLength).toBe(25 * 1024 * 1024)
  })
})

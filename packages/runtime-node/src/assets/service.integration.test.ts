import { describe, expect, it, vi } from "vitest"
import type { OperationActor } from "@underleaf/application-core/documents"
import type { DocumentOperationService } from "@underleaf/application-core/operations"
import type { DocumentRepository } from "@underleaf/application-core/documents"
import type { AuthService } from "../auth/service"
import { AssetService } from "./service"

describe("asset upload validation", () => {
  it("rejects a truncated image signature before persisting an image node", async () => {
    const apply = vi.fn()
    const service = new AssetService(
      "/tmp",
      {} as DocumentRepository,
      { apply } as unknown as DocumentOperationService,
      {} as AuthService,
    )

    await expect(service.add({
      target: { kind: "local", path: "draft.underleaf" },
      expectedRevision: { revision: "sha256:before" },
      operationId: "upload-truncated-image",
      nodeId: "image-1",
      mimeType: "image/png",
      bytes: Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    }, { source: "cli" } satisfies OperationActor)).rejects.toMatchObject({ code: "INVALID_INPUT" })
    expect(apply).not.toHaveBeenCalled()
  })

  it("rejects images above the 25 MiB render capture limit before decoding", async () => {
    const apply = vi.fn()
    const service = new AssetService(
      "/tmp",
      {} as DocumentRepository,
      { apply } as unknown as DocumentOperationService,
      {} as AuthService,
    )

    await expect(service.add({
      target: { kind: "local", path: "draft.underleaf" },
      expectedRevision: { revision: "sha256:before" },
      operationId: "upload-oversized-image",
      nodeId: "image-2",
      mimeType: "image/png",
      bytes: new Uint8Array(25 * 1024 * 1024 + 1),
    }, { source: "cli" } satisfies OperationActor)).rejects.toMatchObject({ code: "INVALID_INPUT" })
    expect(apply).not.toHaveBeenCalled()
  })

  it("reports malformed UTF-8 SVG as invalid input", async () => {
    const apply = vi.fn()
    const service = new AssetService(
      "/tmp",
      {} as DocumentRepository,
      { apply } as unknown as DocumentOperationService,
      {} as AuthService,
    )

    await expect(service.add({
      target: { kind: "local", path: "draft.underleaf" },
      expectedRevision: { revision: "sha256:before" },
      operationId: "upload-invalid-svg",
      nodeId: "image-3",
      mimeType: "image/svg+xml",
      bytes: Uint8Array.from([0xff, 0xfe]),
    }, { source: "cli" } satisfies OperationActor)).rejects.toMatchObject({ code: "INVALID_INPUT" })
    expect(apply).not.toHaveBeenCalled()
  })
})

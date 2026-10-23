import { describe, expect, it, vi } from "vitest"
import type { OperationActor } from "@underleaf/application-core/documents"
import type { DocumentOperationService } from "@underleaf/application-core/operations"
import type { DocumentRepository } from "@underleaf/application-core/documents"
import type { AuthService } from "../auth/service"
import type { ImportWorkerResult } from "../import/worker-protocol"
import { runImportWorker } from "../import/worker-client"
import { AssetService } from "./service"

vi.mock("../import/worker-client", () => ({ runImportWorker: vi.fn() }))

describe("normalized image asset limits", () => {
  it("rejects an oversized normalized PNG before persisting a non-direct source", async () => {
    const oversizedPng = new Uint8Array(25 * 1024 * 1024 + 1)
    vi.mocked(runImportWorker).mockResolvedValue({
      title: "normalized",
      items: [{
        item: { kind: "image", page: 1, confidence: "high", x: 0, y: 0, width: 1, height: 1, caption: "normalized" },
        image: { fileName: "normalized.png", mimeType: "image/png", bytes: oversizedPng, width: 1, height: 1 },
      }],
      diagnostics: [],
      pageCount: 1,
    } as unknown as ImportWorkerResult)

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
      operationId: "upload-oversized-normalized-image",
      nodeId: "image-1",
      mimeType: "image/heic",
      bytes: Uint8Array.from([0, 1, 2]),
    }, { source: "cli" } satisfies OperationActor)).rejects.toMatchObject({ code: "INVALID_INPUT" })

    expect(runImportWorker).toHaveBeenCalledWith("image-worker", expect.anything(), undefined)
    expect(apply).not.toHaveBeenCalled()
  })
})

import { describe, expect, it, vi } from "vitest"
import { ApiError } from "@/lib/api-client"
import { logger } from "@/lib/client-logger"
import { CloudSnapshotRepository } from "./snapshot-repository"
import type { DraftApiClient } from "@/lib/draft-api-client"

const data = {
  content: [{ id: "node-1", type: "p", children: [{ text: "snapshot" }] }],
  title: "Document",
  publishing: {},
  variables: [],
}

describe("cloud snapshot repository", () => {
  it("logs a non-retryable cloud rejection once", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {})
    const api = {
      saveSnapshot: vi.fn().mockRejectedValue(new ApiError("Rejected", 400, { code: "INVALID_SNAPSHOT" })),
    } as unknown as DraftApiClient
    const repository = new CloudSnapshotRepository(api)

    await expect(repository.save("doc-cloud", data, { type: "manual_save" })).resolves.toBe("")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})

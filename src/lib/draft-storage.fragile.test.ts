import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { defaultPdfOptions } from "@/lib/api"
import type { Block } from "@/types/block"
import { saveVersionSnapshot, snapshotThrottleMap } from "./draft-storage"

function makeBlock(id = "b1"): Block {
  return {
    id,
    type: "section",
    data: { heading: "Heading", content: "Body" },
  } as unknown as Block
}

describe("saveVersionSnapshot fragile failures", () => {
  beforeEach(() => {
    snapshotThrottleMap.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.fails("does not return an id for a snapshot rejected by server rate limiting", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "Too many snapshots" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    )
    vi.stubGlobal("fetch", fetchSpy)

    const id = await saveVersionSnapshot(
      "draft-1",
      "Snapshot",
      [makeBlock()],
      "b1",
      defaultPdfOptions,
    )

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(id).toBe("")
  })
})

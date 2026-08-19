import { describe, expect, it, vi } from "vitest"
import { enqueueDraftSave } from "@/lib/draft-save-queue"

describe("enqueueDraftSave", () => {
  it("serializes writes to the same draft", async () => {
    let releaseFirst: (() => void) | undefined
    const order: string[] = []
    const first = enqueueDraftSave("draft-a", () => new Promise<void>((resolve) => {
      order.push("first:start")
      releaseFirst = () => {
        order.push("first:end")
        resolve()
      }
    }))
    const secondTask = vi.fn(async () => { order.push("second") })
    const second = enqueueDraftSave("draft-a", secondTask)

    await Promise.resolve()
    expect(secondTask).not.toHaveBeenCalled()
    releaseFirst?.()
    await Promise.all([first, second])
    expect(order).toEqual(["first:start", "first:end", "second"])
  })

  it("allows separate drafts to save independently", async () => {
    let releaseFirst: (() => void) | undefined
    const first = enqueueDraftSave("draft-a", () => new Promise<void>((resolve) => { releaseFirst = resolve }))
    const otherTask = vi.fn(async () => undefined)
    const other = enqueueDraftSave("draft-b", otherTask)

    await other
    expect(otherTask).toHaveBeenCalledOnce()
    releaseFirst?.()
    await first
  })

  it("continues after a failed write", async () => {
    await expect(enqueueDraftSave("draft-c", async () => { throw new Error("offline") })).rejects.toThrow("offline")
    await expect(enqueueDraftSave("draft-c", async () => undefined)).resolves.toBeUndefined()
  })
})

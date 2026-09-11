import { describe, expect, it, vi } from "vitest"
import { createCompensatingR2Write, withCompensatingR2Write } from "./r2-compensation"

function bucket() {
  return { delete: vi.fn().mockResolvedValue(undefined) } as unknown as R2Bucket
}

describe("R2 compensation", () => {
  it("deletes tracked objects on operation failure and preserves the original error", async () => {
    const r2 = bucket()
    const failure = new Error("CAS failed")
    await expect(withCompensatingR2Write(r2, async (write) => {
      write.track("drafts/u1/d1/versions/v2.json")
      throw failure
    })).rejects.toBe(failure)
    expect(r2.delete).toHaveBeenCalledWith("drafts/u1/d1/versions/v2.json")
  })

  it("does not delete committed objects and supports CAS-loss rollback before retrying", async () => {
    const r2 = bucket()
    const write = createCompensatingR2Write(r2)
    write.track("candidate-1")
    await write.rollback()
    write.track("candidate-2")
    write.commit()
    await write.rollback()
    expect(r2.delete).toHaveBeenCalledTimes(1)
    expect(r2.delete).toHaveBeenCalledWith("candidate-1")
  })

  it("reports cleanup failures without replacing the durable-write error", async () => {
    const cleanup = vi.fn()
    const r2 = { delete: vi.fn().mockRejectedValue(new Error("R2 unavailable")) } as unknown as R2Bucket
    const failure = new Error("pointer failed")
    await expect(withCompensatingR2Write(r2, async (write) => {
      write.track("candidate")
      throw failure
    }, cleanup)).rejects.toBe(failure)
    expect(cleanup).toHaveBeenCalledWith("candidate", expect.any(Error))
  })
})

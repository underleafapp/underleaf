import { describe, expect, it } from "vitest"

import { Separator as SharedSeparator } from "@/components/ui/separator"
import { Separator as PlateSeparator } from "@/components/ui/plate/separator"

describe("shared primitive adapters", () => {
  it("keeps the Plate separator import path backed by the shared implementation", () => {
    expect(PlateSeparator).toBe(SharedSeparator)
  })
})

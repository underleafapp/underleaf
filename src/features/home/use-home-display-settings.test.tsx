import { act, renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { useHomeDisplaySettings } from "./use-home-display-settings"
import { createFakeStoragePort } from "@/test/fake-storage-port"

describe("useHomeDisplaySettings", () => {
  it("reads and persists preferences through an injected storage port", () => {
    const storage = createFakeStoragePort({
      "underleaf:document-sort": "title-asc",
      "underleaf:document-view": "list",
    })
    const { result } = renderHook(() => useHomeDisplaySettings(storage))

    expect(result.current.sortBy).toBe("title-asc")
    expect(result.current.documentView).toBe("list")

    act(() => {
      result.current.setSortBy("updated-asc")
      result.current.setDocumentView("grid")
    })

    expect(storage.snapshot().get("underleaf:document-sort")).toBe("updated-asc")
    expect(storage.snapshot().get("underleaf:document-view")).toBe("grid")
  })
})

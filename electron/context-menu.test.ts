import { describe, it, expect, vi } from "vitest"
import { buildContextMenuTemplate } from "./context-menu.ts"

const baseParams = {
  editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true },
}

function makeHandlers() {
  return {
    correct: vi.fn(),
    addToDictionary: vi.fn(),
    cut: vi.fn(),
    copy: vi.fn(),
    paste: vi.fn(),
    selectAll: vi.fn(),
  }
}

describe("buildContextMenuTemplate", () => {
  it("includes only edit actions when nothing is misspelled", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(baseParams, handlers)
    const labels = items.map((item) => item.label)
    expect(labels).toEqual(["Cut", "Copy", "Paste", "Select All"])
  })

  it("gates edit actions on the edit flags", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      {
        editFlags: { canCut: false, canCopy: true, canPaste: false, canSelectAll: false },
      },
      handlers,
    )
    expect(items.map((item) => item.label)).toEqual(["Copy"])
  })

  it("shows suggestions and add-to-dictionary for a misspelled word", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      {
        ...baseParams,
        misspelledWord: "helo",
        dictionarySuggestions: ["hello", "helio"],
      },
      handlers,
    )
    const labels = items.map((item) => item.label).filter(Boolean)
    expect(labels[0]).toBe("hello")
    expect(labels[1]).toBe("helio")
    expect(labels).toContain("Add “helo” to Dictionary")
    expect(labels).toContain("Cut")
  })

  it("caps suggestions at five", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      {
        ...baseParams,
        misspelledWord: "helo",
        dictionarySuggestions: ["a", "b", "c", "d", "e", "f", "g"],
      },
      handlers,
    )
    const suggestionLabels = items
      .map((item) => item.label)
      .filter((label): label is string => typeof label === "string")
    const suggestions = suggestionLabels.slice(0, suggestionLabels.findIndex((label) => label.startsWith("Add")))
    expect(suggestions).toHaveLength(5)
  })

  it("omits the add-to-dictionary separator when there are no suggestions", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      { ...baseParams, misspelledWord: "helo", dictionarySuggestions: [] },
      handlers,
    )
    const firstLabel = items[0]?.label
    expect(firstLabel).toBe("Add “helo” to Dictionary")
    expect(items[1]).toEqual({ type: "separator" })
  })

  it("wires suggestion clicks to correct()", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      {
        ...baseParams,
        misspelledWord: "helo",
        dictionarySuggestions: ["hello"],
      },
      handlers,
    )
    ;(items[0]!.click as () => void)()
    expect(handlers.correct).toHaveBeenCalledWith("hello")
  })

  it("wires add-to-dictionary and edit actions", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      {
        ...baseParams,
        misspelledWord: "helo",
        dictionarySuggestions: ["hello"],
      },
      handlers,
    )
    const addItem = items.find((item) => item.label === "Add “helo” to Dictionary")
    ;(addItem!.click as () => void)()
    expect(handlers.addToDictionary).toHaveBeenCalledWith("helo")

    const cut = items.find((item) => item.label === "Cut")
    ;(cut!.click as () => void)()
    expect(handlers.cut).toHaveBeenCalled()

    const copy = items.find((item) => item.label === "Copy")
    ;(copy!.click as () => void)()
    expect(handlers.copy).toHaveBeenCalled()

    const paste = items.find((item) => item.label === "Paste")
    ;(paste!.click as () => void)()
    expect(handlers.paste).toHaveBeenCalled()

    const selectAll = items.find((item) => item.label === "Select All")
    ;(selectAll!.click as () => void)()
    expect(handlers.selectAll).toHaveBeenCalled()
  })

  it("returns an empty template when nothing applies", () => {
    expect(
      buildContextMenuTemplate(
        { editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false } },
        makeHandlers(),
      ),
    ).toEqual([])
  })

  it("treats an empty misspelled word as no spelling section", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      { ...baseParams, misspelledWord: "", dictionarySuggestions: ["hello"] },
      handlers,
    )
    expect(items.map((item) => item.label)).toEqual(["Cut", "Copy", "Paste", "Select All"])
  })

  it("renders unicode words in the add-to-dictionary label", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      { ...baseParams, misspelledWord: "café", dictionarySuggestions: [] },
      handlers,
    )
    expect(items[0]?.label).toBe("Add “café” to Dictionary")
  })

  it("keeps duplicate suggestions as provided by the platform", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      { ...baseParams, misspelledWord: "helo", dictionarySuggestions: ["hello", "hello"] },
      handlers,
    )
    const labels = items.map((item) => item.label)
    expect(labels.filter((label) => label === "hello")).toHaveLength(2)
  })

  it("shows only spelling actions when every edit flag is false", () => {
    const handlers = makeHandlers()
    const items = buildContextMenuTemplate(
      {
        editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
        misspelledWord: "helo",
        dictionarySuggestions: [],
      },
      handlers,
    )
    expect(items[0]?.label).toBe("Add “helo” to Dictionary")
    expect(items[1]).toEqual({ type: "separator" })
  })
})

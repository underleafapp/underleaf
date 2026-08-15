import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest"
import { render, screen, within, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { DocumentSettingsSheet } from "./settings-dialog"
import { useDraftStore } from "@/lib/draft-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { defaultPdfOptions } from "@/lib/api"
import type { PdfOptions } from "@/lib/api"

const mockAnalytics = vi.hoisted(() => ({ pdfOptionChanged: vi.fn() }))

vi.mock("motion/react", () => ({
  motion: { div: ({ children, ...props }: any) => <div {...props}>{children}</div> },
}))

vi.mock("@/lib/analytics", () => ({ Analytics: mockAnalytics }))

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  Element.prototype.scrollIntoView = () => {}
})

function seedPdfOptions(pdfOptions: Partial<PdfOptions>) {
  useDraftStore.setState({ pdfOptions: { ...defaultPdfOptions, ...pdfOptions } })
}

function renderDialog() {
  return render(<DocumentSettingsSheet open onOpenChange={() => {}} />)
}

async function openTab(tab: string) {
  await userEvent.click(screen.getByRole("tab", { name: tab }))
}

function switchFor(id: string) {
  return document.getElementById(id) as HTMLElement
}

describe("DocumentSettingsSheet — Layout tab", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    seedPdfOptions({})
  })

  it("renders Layout tab by default", () => {
    renderDialog()
    expect(screen.getByRole("tab", { name: "Layout" })).toBeDefined()
    expect(screen.getByText("Page Numbers")).toBeDefined()
  })

  it("shows page numbers, header and footer as checked when true", () => {
    seedPdfOptions({ pageNumbers: true, header: true, footer: true })
    renderDialog()
    expect(switchFor("s-dialog-page-numbers")).toHaveAttribute("aria-checked", "true")
    expect(switchFor("s-dialog-header")).toHaveAttribute("aria-checked", "true")
    expect(switchFor("s-dialog-footer")).toHaveAttribute("aria-checked", "true")
  })

  it("defaults page numbers and footer to on and header to off for legacy partial options", () => {
    useDraftStore.setState({ pdfOptions: { margin: "normal" } as any })
    renderDialog()
    expect(switchFor("s-dialog-page-numbers")).toHaveAttribute("aria-checked", "true")
    expect(switchFor("s-dialog-footer")).toHaveAttribute("aria-checked", "true")
    expect(switchFor("s-dialog-header")).toHaveAttribute("aria-checked", "false")
  })

  it("toggles page numbers off through the store", async () => {
    renderDialog()
    await userEvent.click(switchFor("s-dialog-page-numbers"))
    expect(useDraftStore.getState().pdfOptions.pageNumbers).toBe(false)
    expect(mockAnalytics.pdfOptionChanged).not.toHaveBeenCalled()
  })

  it("clamps the page number start input", () => {
    renderDialog()
    const input = document.getElementById("s-dialog-page-start") as HTMLInputElement

    fireChange(input, "abc")
    expect(useDraftStore.getState().pdfOptions.pageNumberStart).toBe(1)

    fireChange(input, "0")
    expect(useDraftStore.getState().pdfOptions.pageNumberStart).toBe(1)

    fireChange(input, "10000")
    expect(useDraftStore.getState().pdfOptions.pageNumberStart).toBe(9999)
  })

  it("clamps the page offset input", () => {
    renderDialog()
    const input = document.getElementById("s-dialog-page-offset") as HTMLInputElement

    fireChange(input, "abc")
    expect(useDraftStore.getState().pdfOptions.pageNumberOffset).toBe(0)

    fireChange(input, "-5")
    expect(useDraftStore.getState().pdfOptions.pageNumberOffset).toBe(0)

    fireChange(input, "15000")
    expect(useDraftStore.getState().pdfOptions.pageNumberOffset).toBe(9999)
  })

  it("enables image compression with the previous level and hides the slider when off", async () => {
    seedPdfOptions({ imageCompression: { enabled: false, level: 40 } })
    renderDialog()

    await userEvent.click(switchFor("s-dialog-image-compression"))
    expect(useDraftStore.getState().pdfOptions.imageCompression).toEqual({ enabled: true, level: 40 })

    await userEvent.click(switchFor("s-dialog-image-compression"))
    expect(useDraftStore.getState().pdfOptions.imageCompression).toEqual({ enabled: false })
  })

  it("defaults the compression level to 70 when no level is stored", () => {
    useDraftStore.setState({ pdfOptions: { margin: "normal" } as any })
    renderDialog()
    fireEvent.click(switchFor("s-dialog-image-compression"))
    expect(useDraftStore.getState().pdfOptions.imageCompression).toEqual({ enabled: true, level: 70 })
  })

  it("keeps the stored compression level when re-enabling", () => {
    seedPdfOptions({ imageCompression: { enabled: false, level: 40 } })
    renderDialog()
    fireEvent.click(switchFor("s-dialog-image-compression"))
    expect(useDraftStore.getState().pdfOptions.imageCompression).toEqual({ enabled: true, level: 40 })
  })

  it("updates the compression level from the quality slider", async () => {
    seedPdfOptions({ imageCompression: { enabled: true, level: 70 } })
    renderDialog()

    const slider = document.querySelector('input[type="range"]') as HTMLInputElement
    fireChange(slider, "25")
    expect(useDraftStore.getState().pdfOptions.imageCompression).toEqual({ enabled: true, level: 25 })
  })

  it("does not render the quality slider when compression is disabled", () => {
    renderDialog()
    expect(document.querySelector('input[type="range"]')).toBeNull()
  })
})

describe("DocumentSettingsSheet — Typography tab", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    seedPdfOptions({})
  })

  it("clamps font size to the 0-72 range", () => {
    renderDialog()
    const input = document.getElementById("s-dialog-font-size") as HTMLInputElement

    fireChange(input, "abc")
    expect(useDraftStore.getState().pdfOptions.fontSize).toBe(0)

    fireChange(input, "100")
    expect(useDraftStore.getState().pdfOptions.fontSize).toBe(72)
  })

  it("clamps line spacing to 0-10 and rounds to one decimal", () => {
    renderDialog()
    const input = document.getElementById("s-dialog-line-spacing") as HTMLInputElement

    fireChange(input, "1.26")
    expect(useDraftStore.getState().pdfOptions.lineSpacing).toBe(1.3)

    fireChange(input, "15")
    expect(useDraftStore.getState().pdfOptions.lineSpacing).toBe(10)
  })

  it("shows the stored legacy family name instead of the default placeholder", () => {
    // Legacy drafts store family names ("Source Serif 4"), while Select
    // items are keyed by catalog id — the trigger must still display the
    // selected family (and the right item highlighted in the dropdown).
    seedPdfOptions({ fontFamily: "Source Serif 4" })
    renderDialog()
    expect(screen.getByText("Source Serif 4")).toBeDefined()
  })

  it("shows the default label for stored fonts that do not resolve", () => {
    // An unresolvable value renders as the document default, so the trigger
    // honestly shows "Default" rather than a stale family name.
    seedPdfOptions({ fontFamily: "Times New Roman" })
    renderDialog()
    expect(screen.getByText(`Default (${"Latin Modern Roman"})`)).toBeDefined()
  })

  it("toggles justify text", async () => {
    renderDialog()
    await userEvent.click(switchFor("s-dialog-justify"))
    expect(useDraftStore.getState().pdfOptions.justify).toBe(true)
  })
})

describe("DocumentSettingsSheet — Content tab", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useDraftStore.setState({ pdfOptions: { margin: "normal" } as any, variables: [{ key: "a", value: "1" }] })
  })

  it("auto-enables figure labels when figure numbering is selected", async () => {
    renderDialog()
    await openTab("Content")

    const row = screen.getByText("Figure Numbering").closest("div") as HTMLElement
    await userEvent.click(within(row).getByRole("combobox"))
    await userEvent.click(await screen.findByRole("option", { name: /I, II, III/ }))

    const pdfOptions = useDraftStore.getState().pdfOptions
    expect(pdfOptions.figureNumbering).toBe("I")
    expect(pdfOptions.figureLabels).toBe(true)
  })

  it("does not force labels back on when the user disabled them", async () => {
    seedPdfOptions({ figureLabels: false })
    renderDialog()
    await openTab("Content")

    const row = screen.getByText("Figure Numbering").closest("div") as HTMLElement
    await userEvent.click(within(row).getByRole("combobox"))
    await userEvent.click(await screen.findByRole("option", { name: /I, II, III/ }))

    expect(useDraftStore.getState().pdfOptions.figureLabels).toBe(false)
  })

  it("auto-enables table and math labels from their numbering selects", async () => {
    renderDialog()
    await openTab("Content")

    for (const [label, option] of [["Table Numbering", "I, II, III"], ["Math Numbering", "I, II, III"]] as const) {
      const row = screen.getByText(label).closest("div") as HTMLElement
      await userEvent.click(within(row).getByRole("combobox"))
      await userEvent.click(await screen.findByRole("option", { name: option }))
    }

    const pdfOptions = useDraftStore.getState().pdfOptions
    expect(pdfOptions.tableLabels).toBe(true)
    expect(pdfOptions.mathLabels).toBe(true)
  })

  it("writes PDF metadata fields", async () => {
    renderDialog()
    await openTab("Content")

    const titleInput = document.getElementById("s-dialog-pdf-title") as HTMLInputElement
    await userEvent.type(titleInput, "My Thesis")
    expect(useDraftStore.getState().pdfOptions.pdfTitle).toBe("My Thesis")
  })

  it("adds and removes custom variables", async () => {
    renderDialog()
    await openTab("Content")

    await userEvent.click(screen.getByRole("button", { name: "+ Add" }))
    expect(useDraftStore.getState().variables).toHaveLength(2)

    const removeButtons = screen.getAllByRole("button", { name: "✕" })
    await userEvent.click(removeButtons[1])
    expect(useDraftStore.getState().variables).toEqual([{ key: "a", value: "1" }])
  })

  it("toggles enforce mandatory fields", async () => {
    renderDialog()
    await openTab("Content")
    await userEvent.click(switchFor("s-dialog-enforce-mandatory"))
    expect(useDraftStore.getState().pdfOptions.enforceMandatory).toBe(true)
  })
})

describe("DocumentSettingsSheet — Appearance tab", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    seedPdfOptions({})
    useEditorUIStore.setState({ showBlockIconColors: false })
  })

  it("toggles block icon colors through the editor UI store", async () => {
    renderDialog()
    await openTab("Appearance")

    await userEvent.click(switchFor("s-dialog-block-colors"))
    expect(useEditorUIStore.getState().showBlockIconColors).toBe(true)
  })

  it("reports accent color changes to analytics", async () => {
    renderDialog()
    await openTab("Appearance")

    const row = screen.getByText("Accent Color").closest("div") as HTMLElement
    await userEvent.click(within(row).getByRole("button"))
    await userEvent.click(await screen.findByTitle("Red"))

    expect(mockAnalytics.pdfOptionChanged).toHaveBeenCalledWith("accentColor", "#ef4444")
  })
})

function fireChange(element: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
  setter?.call(element, value)
  element.dispatchEvent(new Event("input", { bubbles: true }))
}

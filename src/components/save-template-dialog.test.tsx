import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { SaveTemplateDialog, blocksToInitialBlocks, extractStyleDefaults } from "./save-template-dialog"
import { useDraftStore } from "@/lib/draft-store"
import type { Block } from "@/types/block"

const { mockSaveCustomTemplate, mockPublishMarketplace, mockToast, mockAnalytics } = vi.hoisted(() => ({
  mockSaveCustomTemplate: vi.fn().mockResolvedValue(undefined),
  mockPublishMarketplace: vi.fn().mockResolvedValue(undefined),
  mockToast: { error: vi.fn(), success: vi.fn() },
  mockAnalytics: { templateSaved: vi.fn() },
}))

vi.mock("@/lib/template-storage", () => ({ saveCustomTemplate: mockSaveCustomTemplate }))
vi.mock("@/lib/marketplace", () => ({ publishMarketplaceTemplate: mockPublishMarketplace }))
vi.mock("sonner", () => ({ toast: mockToast }))
vi.mock("@/lib/analytics", () => ({ Analytics: mockAnalytics }))

function makeBlock(type: string, data: Record<string, unknown> = {}, name?: string, disabled = false): Block {
  return { id: `${type}-${Math.random()}`, type, data, name, disabled } as Block
}

describe("blocksToInitialBlocks", () => {
  it("strips file, preview, _imageId and _ext keys", () => {
    const [result] = blocksToInitialBlocks([
      makeBlock("image", { imageUrl: "https://x/y.png", file: new File([], "x.png"), preview: "data:x", _imageId: "img-1", _ext: "png" }),
    ])
    expect(result.overrides).toEqual({ imageUrl: "https://x/y.png" })
  })

  it("strips empty strings, nulls and undefined values", () => {
    const [result] = blocksToInitialBlocks([
      makeBlock("section", { heading: "H", body: "", subtitle: null, note: undefined, keep: "yes" }),
    ])
    expect(result.overrides).toEqual({ heading: "H", keep: "yes" })
  })

  it("strips empty arrays and empty objects", () => {
    const [result] = blocksToInitialBlocks([
      makeBlock("list", { items: [], emptyObj: {}, keepArr: ["a"] }),
    ])
    expect(result.overrides).toEqual({ keepArr: ["a"] })
  })

  it("keeps non-empty nested objects", () => {
    const [result] = blocksToInitialBlocks([
      makeBlock("section", { meta: { title: "T" }, emptyMeta: { a: "", b: null } }),
    ])
    expect(result.overrides).toEqual({ meta: { title: "T" } })
  })

  it("preserves block name and omits overrides when empty", () => {
    const [named, bare] = blocksToInitialBlocks([
      makeBlock("section", { heading: "" }, "My Block"),
      makeBlock("hr", {}),
    ])
    expect(named).toEqual({ type: "section", name: "My Block" })
    expect(bare).toEqual({ type: "hr" })
  })
})

describe("extractStyleDefaults", () => {
  it("picks the majority variant per block type", () => {
    const result = extractStyleDefaults([
      makeBlock("code", { variant: "minimal" }),
      makeBlock("code", { variant: "minimal" }),
      makeBlock("code", { variant: "terminal" }),
      makeBlock("callout", { variant: "info" }),
    ])
    expect((result as any).code).toBe("minimal")
    expect(result.callout).toBe("info")
  })

  it("picks the first variant on ties", () => {
    const result = extractStyleDefaults([
      makeBlock("code", { variant: "a" }),
      makeBlock("code", { variant: "b" }),
    ])
    expect((result as any).code).toBe("a")
  })

  it("ignores blocks without a variant", () => {
    const result = extractStyleDefaults([makeBlock("section", { heading: "x" })])
    expect(result).toEqual({})
  })
})

describe("SaveTemplateDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSaveCustomTemplate.mockResolvedValue(undefined)
    mockPublishMarketplace.mockResolvedValue(undefined)
    useDraftStore.setState({
      blocks: [makeBlock("section", { heading: "Hi" }, "Intro")],
      pdfOptions: { pageNumbers: true, margin: "normal", accentColor: "#ff0000" } as any,
      title: "My Document",
    })
  })

  it("renders the saved block count and disables save when the name is empty", () => {
    useDraftStore.setState({ title: "Untitled Document" })
    render(<SaveTemplateDialog open onOpenChange={() => {}} />)
    expect(screen.getByText(/will save 1 block/i)).toBeDefined()
    expect(screen.getByRole("button", { name: /save template/i })).toHaveProperty("disabled", true)
  })

  it("pre-fills the name from the document title", () => {
    render(<SaveTemplateDialog open onOpenChange={() => {}} />)
    const input = screen.getByPlaceholderText("My Template") as HTMLInputElement
    expect(input.value).toBe("My Document")
  })

  it("saves a custom template with sanitized blocks and pdf defaults", async () => {
    const onOpenChange = vi.fn()
    render(<SaveTemplateDialog open onOpenChange={onOpenChange} />)

    const nameInput = screen.getByPlaceholderText("My Template")
    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, "Lab Report")
    await userEvent.click(screen.getByRole("button", { name: /save template/i }))

    expect(mockSaveCustomTemplate).toHaveBeenCalledTimes(1)
    const def = mockSaveCustomTemplate.mock.calls[0][0]
    expect(def.id).toMatch(/^custom-/)
    expect(def.name).toBe("Lab Report")
    expect(def.category).toBe("custom")
    expect(def.initialBlocks[0]).toMatchObject({ type: "section", name: "Intro", overrides: { heading: "Hi" } })
    expect(def.pdfDefaults).toMatchObject({ pageNumbers: true, accentColor: "#ff0000" })
    expect(def.pdfDefaults.margin).toBe("normal")
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(mockAnalytics.templateSaved).toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalled()
  })

  it("does not call onUpgrade when a non-premium user saves locally", async () => {
    const onUpgrade = vi.fn()
    render(<SaveTemplateDialog open onOpenChange={() => {}} showMarketplaceOption isPremium={false} onUpgrade={onUpgrade} />)
    await userEvent.click(screen.getByRole("button", { name: /save template/i }))
    expect(onUpgrade).not.toHaveBeenCalled()
    expect(mockSaveCustomTemplate).toHaveBeenCalled()
  })

  it("calls onUpgrade when a non-premium user tries to publish to the marketplace", async () => {
    const onUpgrade = vi.fn()
    render(<SaveTemplateDialog open onOpenChange={() => {}} showMarketplaceOption isPremium={false} onUpgrade={onUpgrade} />)
    await userEvent.click(screen.getByRole("checkbox", { name: /publish to marketplace/i }))
    await userEvent.click(screen.getByRole("button", { name: /save template/i }))

    expect(onUpgrade).toHaveBeenCalled()
    expect(mockSaveCustomTemplate).not.toHaveBeenCalled()
  })

  it("shows an error toast instead of upgrading when no onUpgrade handler is provided", async () => {
    render(<SaveTemplateDialog open onOpenChange={() => {}} showMarketplaceOption isPremium={false} />)
    await userEvent.click(screen.getByRole("checkbox", { name: /publish to marketplace/i }))
    await userEvent.click(screen.getByRole("button", { name: /save template/i }))

    expect(mockToast.error).toHaveBeenCalledWith("Publishing to marketplace requires a Premium plan")
    expect(mockSaveCustomTemplate).not.toHaveBeenCalled()
  })

  it("publishes to the marketplace for premium users", async () => {
    render(<SaveTemplateDialog open onOpenChange={() => {}} showMarketplaceOption isPremium />)
    await userEvent.click(screen.getByRole("checkbox", { name: /publish to marketplace/i }))
    await userEvent.click(screen.getByRole("button", { name: /save template/i }))

    expect(mockPublishMarketplace).toHaveBeenCalledTimes(1)
    expect(mockPublishMarketplace.mock.calls[0][0].id).toMatch(/^market-/)
    expect(mockSaveCustomTemplate).not.toHaveBeenCalled()
  })

  it("surfaces save failures as an error toast", async () => {
    mockSaveCustomTemplate.mockRejectedValue(new Error("quota exceeded"))
    render(<SaveTemplateDialog open onOpenChange={() => {}} />)

    fireEvent.change(screen.getByPlaceholderText("My Template"), { target: { value: "T" } })
    await userEvent.click(screen.getByRole("button", { name: /save template/i }))

    expect(mockToast.error).toHaveBeenCalledWith("quota exceeded")
  })
})

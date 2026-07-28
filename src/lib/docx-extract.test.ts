import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest"

const mockConvertToHtml = vi.fn()
const mockTurndown = vi.fn()

beforeAll(() => {
  File.prototype.arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0))
})

vi.mock("mammoth", () => ({
  default: { convertToHtml: mockConvertToHtml },
}))

vi.mock("turndown", () => ({
  default: vi.fn().mockImplementation(() => ({
    addRule: vi.fn(),
    turndown: mockTurndown,
  })),
}))

const { extractDocx } = await import("./docx-extract")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("extractDocx", () => {
  it("extracts sections from a simple docx with headings", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "<h1>Intro</h1><p>Content</p>", warnings: [] })
    mockTurndown.mockReturnValue("# Intro\n\nContent")

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)

    expect(result.title).toBe("test")
    expect(result.sections).toHaveLength(1)
    expect(result.sections[0].heading).toBe("Intro")
  })

  it("uses filename as title", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "", warnings: [] })
    mockTurndown.mockReturnValue("")

    const file = new File(["fake"], "My Report.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)
    expect(result.title).toBe("My Report")
  })

it("handles docx with no headings", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "<p>Plain text</p>", warnings: [] })
    mockTurndown.mockReturnValue("Plain text")

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)

    expect(result.sections).toHaveLength(1)
    expect(result.sections[0].heading).toBe("")
    expect(result.sections[0].content).toBe("Plain text")
  })

  it("rejects on mammoth conversion failure", async () => {
    mockConvertToHtml.mockRejectedValue(new Error("Corrupt DOCX"))

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    await expect(extractDocx(file)).rejects.toThrow("Corrupt DOCX")
  })

  it("rejects on file read failure", async () => {
    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    vi.spyOn(file, "arrayBuffer").mockRejectedValue(new Error("File read error"))

    await expect(extractDocx(file)).rejects.toThrow("File read error")
  })

  it("rejects on turndown failure", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "<p>Content</p>", warnings: [] })
    mockTurndown.mockImplementation(() => { throw new Error("Turndown error") })

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    await expect(extractDocx(file)).rejects.toThrow("Turndown error")
  })

  it("logs mammoth warnings", async () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {})
    mockConvertToHtml.mockResolvedValue({ value: "<p>Content</p>", warnings: ["Missing relationship"] })
    mockTurndown.mockReturnValue("Content")

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    await extractDocx(file)

    expect(consoleWarn).toHaveBeenCalledWith("DOCX extraction warnings:", ["Missing relationship"])
    consoleWarn.mockRestore()
  })

  it("splits multiple headings into sections", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "<h1>A</h1><p>a</p><h2>B</h2><p>b</p>", warnings: [] })
    mockTurndown.mockReturnValue("# A\n\na\n\n## B\n\nb")

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)

    expect(result.sections).toHaveLength(2)
    expect(result.sections[0].heading).toBe("A")
    expect(result.sections[1].heading).toBe("B")
  })
})
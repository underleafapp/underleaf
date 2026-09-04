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
  it("extracts a shared import model from a simple docx with headings", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "<h1>Intro</h1><p>Content</p>", warnings: [] })
    mockTurndown.mockReturnValue("# Intro\n\nContent")

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)

    expect(result.title).toBe("test")
    expect(result.source).toBe("docx")
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "heading", level: 1, text: "Intro" }),
      expect.objectContaining({ kind: "paragraph" }),
    ]))
    expect(result.items.find((item) => item.kind === "paragraph")).toMatchObject({ text: expect.stringContaining("Content") })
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

    expect(result.items).toEqual([expect.objectContaining({ kind: "paragraph", text: "Plain text" })])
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

  it("recovers readable text when a rich-text conversion fails", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "<p>Content</p>", warnings: [] })
    mockTurndown.mockImplementation(() => { throw new Error("Turndown error") })

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    await expect(extractDocx(file)).resolves.toMatchObject({
      items: [{ kind: "paragraph", text: "Content" }],
    })
  })

  it("logs mammoth warnings", async () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {})
    mockConvertToHtml.mockResolvedValue({ value: "<p>Content</p>", warnings: ["Missing relationship"] })
    mockTurndown.mockReturnValue("Content")

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    await extractDocx(file)

    expect(consoleWarn).toHaveBeenCalledWith(expect.stringContaining("DOCX extraction warnings"))
    consoleWarn.mockRestore()
  })

  it("preserves multiple heading levels in source order", async () => {
    mockConvertToHtml.mockResolvedValue({ value: "<h1>A</h1><p>a</p><h2>B</h2><p>b</p>", warnings: [] })
    mockTurndown.mockReturnValue("# A\n\na\n\n## B\n\nb")

    const file = new File(["fake"], "test.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)

    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "heading", level: 1, text: "A" }),
      expect.objectContaining({ kind: "heading", level: 2, text: "B" }),
    ]))
  })

  it("handles nested tables without flattening child rows into outer table", async () => {
    const html = `
      <table>
        <tr><th>Col 1</th><th>Col 2</th></tr>
        <tr>
          <td>Outer Cell</td>
          <td>
            <table>
              <tr><td>Inner 1</td><td>Inner 2</td></tr>
            </table>
          </td>
        </tr>
      </table>
    `
    mockConvertToHtml.mockResolvedValue({ value: html, warnings: [] })
    mockTurndown.mockImplementation((s: string) => s.replace(/<[^>]+>/g, "").trim())

    const file = new File(["fake"], "nested.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)

    const tables = result.items.filter((item) => item.kind === "table")
    expect(tables.length).toBeGreaterThan(0)
    // Outer table should only have 1 data row (not flattened)
    const outer = tables[0] as any
    expect(outer.headers).toEqual(["Col 1", "Col 2"])
    expect(outer.rows.length).toBe(1)
  })

  it("extracts images inside table cells as image items", async () => {
    const pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    const html = `
      <table>
        <tr>
          <td><img src="data:image/png;base64,${pngBase64}" alt="Cell Graph" /></td>
          <td>Description</td>
        </tr>
      </table>
    `
    mockConvertToHtml.mockResolvedValue({ value: html, warnings: [] })
    mockTurndown.mockImplementation((s: string) => s)

    const file = new File(["fake"], "table-img.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })
    const result = await extractDocx(file)

    const images = result.items.filter((item) => item.kind === "image")
    expect(images.length).toBe(1)
    expect((images[0] as any).caption).toBe("Cell Graph")
  })
})

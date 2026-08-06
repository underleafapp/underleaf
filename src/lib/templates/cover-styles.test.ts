import { describe, it, expect } from "vitest"
import { renderCover } from "./cover-styles"

const baseData = {
  title: "My Paper",
  author: "John Doe",
  subject: "Mathematics",
  college: "MIT",
  registrationNumber: "2024-001",
  date: "2024-01-15",
}

describe("renderCover", () => {
  it("renders default (centered) variant", () => {
    const result = renderCover({
      ...baseData,
      lines: [{ label: "Course", value: "CS101" }, { label: "", value: "" }],
    })
    expect(result).toContain("align(center + top")
    expect(result).toContain("My Paper")
    expect(result).toContain("John Doe")
    expect(result).toContain("Mathematics")
    expect(result).toContain("MIT")
    expect(result).toContain("2024-001")
    expect(result).toContain("2024-01-15")
    expect(result).toContain("Course: CS101")
    expect(result).toContain("pagebreak")
  })

  it("renders default (centered) with custom lines", () => {
    const result = renderCover({
      ...baseData,
      lines: [{ label: "Prof", value: "Smith" }, { label: "TA", value: "Jones" }],
    })
    expect(result).toContain("Prof: Smith")
    expect(result).toContain("TA: Jones")
  })

  it("renders default with empty title", () => {
    const result = renderCover({ ...baseData, title: "" })
    expect(result).toContain("Untitled")
  })

  it("renders default with no date, omits date", () => {
    const result = renderCover({ ...baseData, date: "" })
    expect(result).not.toContain("2024-01-15")
    expect(result).not.toContain("undefined")
  })

  it("renders minimal variant", () => {
    const result = renderCover(baseData, "minimal")
    expect(result).toContain("align(left")
    expect(result).toContain("#line(length: 40%")
    expect(result).toContain("My Paper")
    expect(result).toContain("John Doe")
    expect(result).toContain("Mathematics")
  })

  it("renders minimal with missing optional fields", () => {
    const result = renderCover({ title: "T", author: "", subject: "", college: "", registrationNumber: "", date: "", lines: [] }, "minimal")
    expect(result).toContain("T")
    expect(result).not.toContain("undefined")
  })

  it("renders minimal with custom lines", () => {
    const result = renderCover({
      ...baseData,
      lines: [{ label: "Course", value: "CS101" }, { label: "Prof", value: "Smith" }],
    }, "minimal")
    expect(result).toContain("align(left")
    expect(result).toContain("Course: CS101")
    expect(result).toContain("Prof: Smith")
  })

  it("renders academic variant", () => {
    const result = renderCover({
      ...baseData,
      lines: [{ label: "Course", value: "CS101" }],
    }, "academic")
    expect(result).toContain("align(center")
    expect(result).toContain("28pt")
    expect(result).toContain("My Paper")
    expect(result).toContain("MIT")
    expect(result).toContain("John Doe")
    expect(result).toContain("Course: CS101")
    expect(result).toContain("block(width: 60%, stroke")
  })

  it("renders academic with custom lines", () => {
    const result = renderCover({
      ...baseData,
      lines: [{ label: "Prof", value: "Smith" }, { label: "TA", value: "Jones" }],
    }, "academic")
    expect(result).toContain("Prof: Smith")
    expect(result).toContain("TA: Jones")
  })

  it("renders academic with no extra lines", () => {
    const result = renderCover(baseData, "academic")
    expect(result).toContain("John Doe")
    expect(result).toContain("2024-001")
  })

  it("escapes special characters in all variants", () => {
    for (const variant of [undefined, "minimal", "academic"] as const) {
      const result = renderCover({ ...baseData, title: "Test [foo] #bar", lines: [{ label: "Course [x]", value: "CS #1" }] }, variant)
      expect(result).not.toContain("[foo]")
      expect(result).toContain("\\[foo\\]")
      expect(result).not.toContain("[x]")
      expect(result).toContain("\\[x\\]")
    }
  })
})

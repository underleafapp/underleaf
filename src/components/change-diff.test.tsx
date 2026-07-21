import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { ChangeDiff, type ChangeRecord } from "./change-diff"
import type { Block } from "@/types/block"

function makeBlock(id: string, type: Block["type"] = "section", data: Record<string, unknown> = {}): Block {
  return { id, type, data }
}

function record(overrides: Partial<ChangeRecord>): ChangeRecord {
  return {
    id: "r1",
    operation: "modified",
    blockId: "b1",
    blockType: "section",
    before: makeBlock("b1"),
    after: makeBlock("b1"),
    ...overrides,
  }
}

describe("ChangeDiff", () => {
  it("renders added change", () => {
    render(<ChangeDiff change={record({ operation: "added", after: makeBlock("b1", "section", { heading: "New Section" }) })} />)
    expect(screen.getByText("section")).toBeInTheDocument()
    expect(screen.getByText(/"New Section"/)).toBeInTheDocument()
  })

  it("renders removed change", () => {
    render(<ChangeDiff change={record({ operation: "removed", blockType: "code", before: makeBlock("b1", "code", { language: "python", code: "print(1)" }) })} />)
    expect(screen.getByText("code")).toBeInTheDocument()
  })

  it("renders modified change with before and after", () => {
    render(
      <ChangeDiff
        change={record({
          before: makeBlock("b1", "section", { heading: "Old" }),
          after: makeBlock("b1", "section", { heading: "New" }),
        })}
      />,
    )
    expect(screen.getByText(/"Old"/)).toBeInTheDocument()
    expect(screen.getByText(/"New"/)).toBeInTheDocument()
  })

  it("renders reordered change", () => {
    render(<ChangeDiff change={record({ operation: "reordered", blockName: "Blocks" })} />)
    expect(screen.getByText("Reordered")).toBeInTheDocument()
    expect(screen.getByText("Blocks")).toBeInTheDocument()
  })

  it("uses blockName over summary", () => {
    render(
      <ChangeDiff
        change={record({
          operation: "added",
          blockName: "Custom Name",
          after: makeBlock("b1", "section", { heading: "Section Heading" }),
        })}
      />,
    )
    expect(screen.getByText("Custom Name")).toBeInTheDocument()
  })
})

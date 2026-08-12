import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { BlockModelDiagram, CompilePipelineDiagram } from "./blog-diagrams"

describe("blog diagrams", () => {
  it("BlockModelDiagram shows the block types and compiled document", () => {
    render(<BlockModelDiagram />)
    expect(screen.getByText("Blocks")).toBeInTheDocument()
    for (const label of ["Cover", "Section", "Code", "Image", "Math", "Chart", "Table", "TOC"]) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
    expect(screen.getByText("Compiled Document")).toBeInTheDocument()
  })

  it("CompilePipelineDiagram renders without error", () => {
    const { container } = render(<CompilePipelineDiagram />)
    expect(container.firstChild).toBeInTheDocument()
  })
})
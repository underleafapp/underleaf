import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { SourceView } from "./source-view"

describe("SourceView", () => {
  it("renders source code with line numbers", () => {
    const { container } = render(<SourceView source="line1\nline2\nline3" title="test" />)
    const rows = container.querySelectorAll("tbody tr")
    expect(rows.length).toBe(1)
    expect(rows[0].textContent).toContain("line1")
  })

  it("shows filename in header as title.typ", () => {
    render(<SourceView source="" title="MyDoc" />)
    expect(screen.getByText("MyDoc.typ")).toBeInTheDocument()
  })

  it("shows Untitled when no title", () => {
    render(<SourceView source="" title="" />)
    expect(screen.getByText("Untitled.typ")).toBeInTheDocument()
  })

  it("shows check icon after copy", async () => {
    const user = userEvent.setup()
    render(<SourceView source="test" title="test" />)
    await user.click(screen.getByTitle("Copy Typst source code"))
    const checkIcon = document.querySelector(".lucide-check")
    expect(checkIcon).toBeTruthy()
  })

  it("renders download button", () => {
    render(<SourceView source="content" title="test" />)
    expect(screen.getByTitle("Download .typ file")).toBeInTheDocument()
  })
})

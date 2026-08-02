import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { SourceView } from "./source-view"
import { toast } from "sonner"

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

describe("SourceView", () => {
  it("renders source code with line numbers", () => {
    const { container } = render(<SourceView source={"line1\nline2\nline3"} title="test" />)
    const rows = container.querySelectorAll("tbody tr")
    expect(rows.length).toBe(3)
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

  it("renders a copy button", () => {
    render(<SourceView source="test" title="test" />)
    expect(screen.getByTitle("Copy Typst source code")).toBeInTheDocument()
  })

  it("renders download button", () => {
    render(<SourceView source="content" title="test" />)
    expect(screen.getByTitle("Download .typ file")).toBeInTheDocument()
  })

  it("copies the source text to the clipboard", async () => {
    const user = userEvent.setup()
    const writeTextSpy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)
    render(<SourceView source={"line1\nline2"} title="doc" />)

    await user.click(screen.getByTitle("Copy Typst source code"))

    expect(writeTextSpy).toHaveBeenCalledWith("line1\nline2")
    expect(toast.success).toHaveBeenCalledWith("Copied Typst source code to clipboard")
  })

  it("downloads the source as a .typ file", () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    render(<SourceView source="content" title="My Doc" />)

    fireEvent.click(screen.getByTitle("Download .typ file"))

    expect(clickSpy).toHaveBeenCalled()
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0] as Blob | undefined
    expect(blob).toBeInstanceOf(Blob)
    expect(blob!.type).toBe("text/plain;charset=utf-8")
    clickSpy.mockRestore()
  })

  it("shows a truncation notice for sources over 5000 lines", () => {
    const source = Array.from({ length: 5001 }, (_, i) => `line${i}`).join("\n")
    render(<SourceView source={source} title="big" />)
    expect(screen.getByText(/Showing the first 5,000 lines/)).toBeInTheDocument()
  })

  it("renders one row per source line with line numbers", () => {
    const { container } = render(<SourceView source={"a\nb\nc"} title="t" />)
    const rows = container.querySelectorAll("tbody tr")
    expect(rows.length).toBe(3)
    const numbers = [...rows].map((r) => r.querySelector("td")?.textContent)
    expect(numbers).toEqual(["1", "2", "3"])
  })

  it("shows an error toast when copying fails", async () => {
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"))
    render(<SourceView source="content" title="doc" />)
    await userEvent.click(screen.getByTitle("Copy Typst source code"))
    expect(toast.error).toHaveBeenCalledWith("Failed to copy code")
  })

  it("shows an error toast when downloading fails", () => {
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => { throw new Error("no") }) })
    render(<SourceView source="content" title="doc" />)
    fireEvent.click(screen.getByTitle("Download .typ file"))
    expect(toast.error).toHaveBeenCalledWith("Failed to download file")
    vi.unstubAllGlobals()
  })

  it("names the download file from the title", () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    render(<SourceView source="content" title="My Cool Doc" />)
    fireEvent.click(screen.getByTitle("Download .typ file"))
    const anchor = clickSpy.mock.instances[0] as unknown as HTMLAnchorElement
    expect(anchor.download).toBe("my_cool_doc.typ")
    clickSpy.mockRestore()
  })
})

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { useDocumentStore } from "@/editor/document/store"
import { CoverPageDialog } from "./cover-page-dialog"

describe("CoverPageDialog", () => {
  beforeEach(() => { useDocumentStore.getState().setPublishing({}) })

  it("writes the cover into the document's publishing settings", () => {
    useDocumentStore.getState().setPublishing({ coverPage: { enabled: true } })
    render(<CoverPageDialog open onOpenChange={() => {}} />)
    fireEvent.change(screen.getByLabelText("Cover author"), { target: { value: "Ada" } })
    fireEvent.click(screen.getByRole("radio", { name: "Academic" }))
    fireEvent.click(screen.getByRole("button", { name: /add line/i }))
    fireEvent.change(screen.getByLabelText("Detail 1 label"), { target: { value: "Supervisor" } })
    expect(useDocumentStore.getState().publishing.coverPage).toMatchObject({
      enabled: true, author: "Ada", variant: "academic", lines: [{ label: "Supervisor", value: "" }],
    })
  })

  it("ignores malformed saved details", () => {
    useDocumentStore.getState().setPublishing({ coverPage: { enabled: true, lines: [null, { label: 42, value: "Valid" }] } })
    render(<CoverPageDialog open onOpenChange={() => {}} />)
    expect(screen.getByLabelText("Detail 1 value")).toHaveValue("Valid")
    expect(screen.getByLabelText("Detail 1 label")).toHaveValue("")
    expect(screen.queryByLabelText("Detail 2 label")).toBeNull()
  })

  it("turns the cover off but keeps its fields when removed", () => {
    useDocumentStore.getState().setPublishing({ coverPage: { enabled: true, author: "Ada" } })
    const onOpenChange = vi.fn()
    render(<CoverPageDialog open onOpenChange={onOpenChange} />)
    fireEvent.click(screen.getByRole("button", { name: "Remove cover page" }))
    expect(useDocumentStore.getState().publishing.coverPage).toMatchObject({ enabled: false, author: "Ada" })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { useDocumentStore } from "@/editor/document/store"
import { FrontMatterDialog } from "./front-matter-dialog"

describe("FrontMatterDialog", () => {
  beforeEach(() => { useDocumentStore.getState().setPublishing({}) })

  it("writes title, authors and affiliations into the document's publishing settings", () => {
    render(<FrontMatterDialog open onOpenChange={() => {}} />)
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Compact Things" } })
    fireEvent.click(screen.getByRole("button", { name: /add affiliation/i }))
    fireEvent.change(screen.getByLabelText("Affiliation 1"), { target: { value: "MIT" } })
    fireEvent.click(screen.getByRole("button", { name: /add author/i }))
    fireEvent.change(screen.getByLabelText("Author 1 name"), { target: { value: "Ada" } })
    fireEvent.click(screen.getByLabelText("Author 1 affiliation 1"))
    fireEvent.change(screen.getByLabelText("Abstract"), { target: { value: "About things." } })
    fireEvent.change(screen.getByLabelText("Keywords (comma separated)"), { target: { value: "a, b" } })
    expect(useDocumentStore.getState().publishing.frontMatter).toEqual({
      title: "Compact Things", authors: [{ name: "Ada", affiliations: [0] }], affiliations: ["MIT"], abstract: "About things.", keywords: ["a", "b"],
    })
  })

  it("removes the key when everything is cleared and starts from the saved value", () => {
    useDocumentStore.getState().setPublishing({ frontMatter: { title: "Saved" } })
    render(<FrontMatterDialog open onOpenChange={() => {}} />)
    const title = screen.getByLabelText("Title") as HTMLInputElement
    expect(title.value).toBe("Saved")
    fireEvent.change(title, { target: { value: "" } })
    expect("frontMatter" in useDocumentStore.getState().publishing).toBe(false)
  })
})

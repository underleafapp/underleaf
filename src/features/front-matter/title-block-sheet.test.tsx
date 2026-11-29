import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { useDocumentStore } from "@/editor/document/store"
import { TitleBlockSheet } from "./title-block-sheet"

// jsdom has no layout, so innerText is missing; the fields read it to save.
const innerText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText")
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "innerText", { configurable: true, get() { return this.textContent ?? "" }, set(value: string) { this.textContent = value } })
})
afterAll(() => {
  if (innerText) Object.defineProperty(HTMLElement.prototype, "innerText", innerText)
  else delete (HTMLElement.prototype as { innerText?: string }).innerText
})

const frontMatter = () => useDocumentStore.getState().publishing.frontMatter

function type(field: HTMLElement, text: string) {
  act(() => { field.focus(); field.textContent = text; field.blur() })
}

describe("TitleBlockSheet", () => {
  beforeEach(() => { useDocumentStore.getState().setPublishing({ frontMatter: { title: "Draft", authors: [{ name: "Ada", affiliations: [0] }], affiliations: ["MIT"] } }) })

  it("edits the title block where it prints and saves it as front matter", () => {
    render(<TitleBlockSheet editable staticHtml="" style={{}} />)
    type(screen.getByRole("textbox", { name: "Title" }), "Compact Things")
    type(screen.getByRole("textbox", { name: "comma, separated, keywords" }), "a, b")
    expect(frontMatter()).toEqual({ title: "Compact Things", authors: [{ name: "Ada", affiliations: [0] }], affiliations: ["MIT"], keywords: ["a", "b"] })
    // The affiliation mark stays beside the author's name, as in print.
    expect(screen.getAllByText("1").length).toBeGreaterThan(0)
  })

  it("removes an author with Backspace in an empty name, and the whole block with Remove", () => {
    render(<TitleBlockSheet editable staticHtml="" style={{}} />)
    const author = screen.getByRole("textbox", { name: "Author" })
    act(() => { author.focus(); author.textContent = "" })
    fireEvent.keyDown(author, { key: "Backspace" })
    expect(frontMatter()).toEqual({ title: "Draft", affiliations: ["MIT"] })
    fireEvent.click(screen.getByRole("button", { name: "Remove" }))
    expect("frontMatter" in useDocumentStore.getState().publishing).toBe(false)
  })

  it("shows the printed markup when the page cannot be edited", () => {
    const { container } = render(<TitleBlockSheet editable={false} staticHtml='<header class="ul-front">X</header>' style={{}} />)
    expect(container.querySelector(".ul-front")?.textContent).toBe("X")
    expect(screen.queryByRole("textbox")).toBeNull()
  })
})

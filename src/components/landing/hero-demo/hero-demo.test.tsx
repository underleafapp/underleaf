import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { HeroDemo } from "./hero-demo"

describe("HeroDemo interactions", () => {
  const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth")

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 })
  })

  afterAll(() => {
    if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth)
  })

  const press = (element: Element) => {
    fireEvent.pointerDown(element)
    fireEvent.click(element)
  }

  it("switches tabs and applies Format settings directly to the page", () => {
    const { container } = render(<HeroDemo />)
    press(screen.getByRole("tab", { name: "Format" }))

    fireEvent.change(screen.getByLabelText("Page color"), { target: { value: "midnight" } })
    fireEvent.change(screen.getByLabelText("Paper size"), { target: { value: "a5" } })
    press(screen.getByRole("switch", { name: "Numbering" }))
    press(screen.getByRole("switch", { name: "Justify text" }))
    press(within(screen.getByRole("radiogroup", { name: "Margins" })).getByRole("radio", { name: "Wide" }))

    const doc = container.querySelector(".uh-doc")
    expect(doc).toHaveAttribute("data-dark-paper")
    expect(doc).toHaveAttribute("data-numbering", "off")
    expect(doc).toHaveAttribute("data-justify", "on")
    expect(doc).toHaveAttribute("data-margin", "wide")
  })

  it("restores a saved version from History and offers the working prompt chip", () => {
    render(<HeroDemo />)
    press(screen.getByRole("tab", { name: "History" }))
    press(screen.getByRole("button", { name: /Before Results/i }))

    const bar = screen.getByRole("toolbar", { name: "Saved version" })
    press(within(bar).getByRole("button", { name: "Restore" }))
    expect(screen.getByText(/Restored the version from Today, 1:48 PM/i)).toBeInTheDocument()

    press(screen.getByRole("tab", { name: "Chipi" }))
    press(screen.getByRole("button", { name: /Add a Results section with a chart/i }))
    expect(screen.getByLabelText("Demo prompt")).toHaveValue("Add a Results section with a plot of cost against noise")
  })

  it("switches agents, toggles Continuous view, and hides/shows the sidebar", () => {
    const { container } = render(<HeroDemo />)
    press(screen.getByRole("button", { name: "Model and thinking" }))
    press(screen.getByRole("menuitemradio", { name: /Codex/i }))
    expect(screen.getByRole("button", { name: "Model and thinking" })).toHaveTextContent("GPT-5 · High")

    press(screen.getByRole("button", { name: "Continuous" }))
    expect(container.querySelector(".uh-desk")).toHaveAttribute("data-view", "continuous")

    press(screen.getByRole("button", { name: "Sidebar" }))
    expect(screen.getByRole("button", { name: "Sidebar" })).toHaveAttribute("aria-expanded", "false")
    expect(container.querySelector(".uh-panel")).toBeNull()
  })
})

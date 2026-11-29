import { afterEach, describe, expect, it } from "vitest"
import { useState } from "react"
import { fireEvent, render, screen } from "@testing-library/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { PageSettingsPanel, type PanelTab } from "./page-settings-panel"

function Panel({ initialTab }: { initialTab: PanelTab }) {
  const [tab, setTab] = useState<PanelTab>(initialTab)
  return <PageSettingsPanel tab={tab} onTabChange={setTab} />
}

const publishing = () => useDocumentStore.getState().publishing as Record<string, unknown>

describe("PageSettingsPanel", () => {
  afterEach(() => resetDocumentStore())

  it("names the style a document follows, and counts changes from it", () => {
    useDocumentStore.setState({ publishing: { columns: 2, fontSize: 10, margin: "compact", lineSpacing: 0.55, justify: true, headingNumbering: "1.1" } })
    render(<Panel initialTab="style" />)
    // A document from before styles is matched to the nearest built-in.
    expect(screen.getByRole("heading", { name: "Conference" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Increase font size" }))
    expect(publishing()).toMatchObject({ fontSize: 10.5, styleRef: { id: "builtin:conference" } })
    expect(screen.getByText("Modified · 1 change")).toBeInTheDocument()
  })

  it("puts one value back to the style's with its change dot, or all of them with Revert", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("button", { name: "Increase font size" }))
    fireEvent.click(screen.getByRole("switch", { name: "Justify" }))
    fireEvent.click(screen.getByRole("button", { name: /Reset size to the style/ }))
    expect(publishing()).toMatchObject({ fontSize: 11, justify: true })
    fireEvent.click(screen.getByRole("button", { name: "Revert" }))
    expect(publishing()).toMatchObject({ fontSize: 11, justify: false })
    expect(screen.queryByText(/Modified/)).toBeNull()
  })

  it("stores the accent as a style token and won't pick colors unreadable on the page", () => {
    useDocumentStore.setState({ publishing: { accentColor: "#1d4ed8" } })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("button", { name: "Color" }))
    fireEvent.click(screen.getByRole("radio", { name: "#059669" }))
    expect(publishing().style).toMatchObject({ accent: "#059669" })
    expect(publishing()).not.toHaveProperty("accentColor")
  })

  it("keeps document-only settings out of the style", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="style" />)
    const field = screen.getByLabelText("Watermark")
    fireEvent.change(field, { target: { value: "DRAFT" } })
    expect(publishing().watermark).toBeUndefined()
    fireEvent.blur(field)
    expect(publishing().watermark).toBe("DRAFT")
    expect(screen.queryByText(/Modified/)).toBeNull()
  })

  it("has no separate Page tab", () => {
    render(<Panel initialTab="style" />)
    expect(screen.queryByRole("tab", { name: "Page" })).toBeNull()
  })
})

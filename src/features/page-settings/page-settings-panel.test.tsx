import { afterEach, describe, expect, it } from "vitest"
import { Plate, usePlateEditor } from "platejs/react"
import { useState } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { PageSettingsPanel, type PanelTab } from "./page-settings-panel"

function Panel({ initialTab }: { initialTab: PanelTab }) {
  const [tab, setTab] = useState<PanelTab>(initialTab)
  const editor = usePlateEditor()
  return <Plate editor={editor}><PageSettingsPanel tab={tab} onTabChange={setTab} /></Plate>
}

const publishing = () => useDocumentStore.getState().publishing as Record<string, unknown>

describe("PageSettingsPanel", () => {
  afterEach(() => resetDocumentStore())

  it("shows document statistics on demand and hides irrelevant tabs", () => {
    render(<Panel initialTab="document" />)
    expect(screen.queryByRole("tab", { name: "Block" })).toBeNull()
    expect(screen.queryByRole("tab", { name: "Info" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Document statistics" }))
    expect(screen.getByText("Words")).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Document" })).toBeInTheDocument()
    expect(screen.queryByRole("tab", { name: "Style" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Style:/ })).toBeNull()
  })

  it("changes text size as a document setting", () => {
    useDocumentStore.setState({ publishing: { fontSize: 12 } })
    render(<Panel initialTab="document" />)
    fireEvent.click(screen.getByRole("button", { name: "Increase font size" }))
    expect(publishing().fontSize).toBe(13)
  })

  it("stores the accent as a style token", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="document" />)
    fireEvent.click(screen.getByRole("radio", { name: "Green" }))
    expect(publishing().style).toMatchObject({ accent: "#059669" })
  })

  it("exposes heading color and a line under headings", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="document" />)
    fireEvent.click(screen.getByRole("radio", { name: "Accent" }))
    fireEvent.click(screen.getByRole("switch", { name: "Line under headings" }))
    expect(publishing().style).toMatchObject({ headingColor: "accent", headingStyle: "rule" })
  })

  it("keeps an override on a preset document as a difference from it", () => {
    useDocumentStore.setState({ publishing: { theme: "humanities" } })
    render(<Panel initialTab="document" />)
    fireEvent.click(screen.getByRole("radio", { name: "Text" }))
    expect(publishing()).toMatchObject({ theme: "humanities", style: { headingColor: "ink" } })
  })

  it("shows header, footer and watermark in view", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="document" />)
    const field = screen.getByLabelText("Watermark")
    fireEvent.change(field, { target: { value: "DRAFT" } })
    fireEvent.blur(field)
    expect(publishing().watermark).toBe("DRAFT")
  })

  it("sets page layout without touching the look", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="document" />)
    fireEvent.click(screen.getByRole("radio", { name: "Wide" }))
    expect(publishing().margin).toBe("wide")
    expect(publishing()).not.toHaveProperty("style")
  })

  it("offers no two-column setting, since print has one column", () => {
    render(<Panel initialTab="document" />)
    expect(screen.queryByRole("radio", { name: "Two" })).toBeNull()
  })

  it("shows the History tab only when a document id is provided", () => {
    const { rerender } = render(<Panel initialTab="document" />)
    expect(screen.queryByRole("tab", { name: "History" })).toBeNull()
    function WithHistory() {
      const [tab, setTab] = useState<PanelTab>("document")
      const editor = usePlateEditor()
      return <Plate editor={editor}><PageSettingsPanel tab={tab} onTabChange={setTab} historyDocumentId="doc-1" /></Plate>
    }
    rerender(<WithHistory />)
    expect(screen.getByRole("tab", { name: "History" })).toBeInTheDocument()
  })

  it("sets heading and body fonts independently", async () => {
    const user = userEvent.setup()
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="document" />)
    await user.click(screen.getByRole("combobox", { name: "Heading font" }))
    await user.click(await screen.findByRole("option", { name: "Playfair Display" }))
    expect(publishing().style).toMatchObject({ headingFont: "playfair-display" })
    expect(publishing().style).not.toHaveProperty("bodyFont")

    await user.click(screen.getByRole("combobox", { name: "Body font" }))
    expect(screen.queryByRole("option", { name: "Playfair Display" })).toBeNull()
    await user.click(await screen.findByRole("option", { name: "Inter" }))
    expect(publishing().style).toMatchObject({ headingFont: "playfair-display", bodyFont: "inter" })
  })
})

import { afterEach, describe, expect, it } from "vitest"
import { Plate, PlateContent, usePlateEditor } from "platejs/react"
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
  afterEach(() => { resetDocumentStore(); localStorage.clear() })

  it("shows the clicked block's settings over the document's, in one tab that stays", async () => {
    function Blocks() {
      const editor = usePlateEditor({ value: [{ id: "a", type: "p", children: [{ text: "x" }] }, { id: "b", type: "hr", children: [{ text: "" }] }] as never })
      return <Plate editor={editor}><PlateContent /><button type="button" onClick={() => editor.tf.select({ path: [1, 0], offset: 0 })}>pick</button><PageSettingsPanel tab="format" onTabChange={() => {}} historyDocumentId="doc-1" agentSessionId="file:x" /></Plate>
    }
    render(<Blocks />)
    const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent)
    expect(tabs()).toEqual(["Chipi", "Format", "History"])
    expect(screen.queryByRole("button", { name: "Divider" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "pick" }))
    expect(tabs()).toEqual(["Chipi", "Format", "History"])
    const divider = await screen.findByRole("button", { name: "Divider" })
    expect(divider.compareDocumentPosition(screen.getByRole("button", { name: "Document" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(divider)
    expect(divider).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("radiogroup", { name: "Divider length" })).toBeNull()
  })

  it("folds the document's settings, and remembers it", () => {
    const { unmount } = render(<Panel initialTab="format" />)
    fireEvent.click(screen.getByRole("button", { name: "Document" }))
    expect(screen.queryByRole("group", { name: "Font size" })).toBeNull()
    unmount()
    render(<Panel initialTab="format" />)
    expect(screen.getByRole("button", { name: "Document" })).toHaveAttribute("aria-expanded", "false")
  })

  it("changes text size as a document setting", () => {
    useDocumentStore.setState({ publishing: { fontSize: 12 } })
    render(<Panel initialTab="format" />)
    fireEvent.click(screen.getByRole("button", { name: "Increase font size" }))
    expect(publishing().fontSize).toBe(13)
  })

  it("stores the accent as a style token", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="format" />)
    fireEvent.click(screen.getByRole("radio", { name: "Green" }))
    expect(publishing().style).toMatchObject({ accent: "#059669" })
  })

  it("exposes heading color and a line under headings", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="format" />)
    fireEvent.click(screen.getByRole("radio", { name: "Accent" }))
    fireEvent.click(screen.getByRole("switch", { name: "Line under headings" }))
    expect(publishing().style).toMatchObject({ headingColor: "accent", headingStyle: "rule" })
  })

  it("keeps an override on a preset document as a difference from it", () => {
    useDocumentStore.setState({ publishing: { theme: "humanities" } })
    render(<Panel initialTab="format" />)
    fireEvent.click(screen.getByRole("radio", { name: "Text" }))
    expect(publishing()).toMatchObject({ theme: "humanities", style: { headingColor: "ink" } })
  })

  it("shows header, footer and watermark in view", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="format" />)
    const field = screen.getByLabelText("Watermark")
    fireEvent.change(field, { target: { value: "DRAFT" } })
    fireEvent.blur(field)
    expect(publishing().watermark).toBe("DRAFT")
  })

  it("sets page layout without touching the look", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="format" />)
    fireEvent.click(screen.getByRole("radio", { name: "Wide" }))
    expect(publishing().margin).toBe("wide")
    expect(publishing()).not.toHaveProperty("style")
  })

  it("offers no two-column setting, since print has one column", () => {
    render(<Panel initialTab="format" />)
    expect(screen.queryByRole("radio", { name: "Two" })).toBeNull()
  })

  it("shows the History tab only when a document id is provided", () => {
    const { rerender } = render(<Panel initialTab="format" />)
    expect(screen.queryByRole("tab", { name: "History" })).toBeNull()
    function WithHistory() {
      const [tab, setTab] = useState<PanelTab>("format")
      const editor = usePlateEditor()
      return <Plate editor={editor}><PageSettingsPanel tab={tab} onTabChange={setTab} historyDocumentId="doc-1" /></Plate>
    }
    rerender(<WithHistory />)
    expect(screen.getByRole("tab", { name: "History" })).toBeInTheDocument()
  })

  it("sets heading and body fonts independently", async () => {
    const user = userEvent.setup()
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="format" />)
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

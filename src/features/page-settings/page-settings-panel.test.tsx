import { afterEach, describe, expect, it } from "vitest"
import { useState } from "react"
import { fireEvent, render, screen } from "@testing-library/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { PageSettingsPanel, type PanelTab } from "./page-settings-panel"

function Panel({ initialTab }: { initialTab: PanelTab }) {
  const [tab, setTab] = useState<PanelTab>(initialTab)
  return <PageSettingsPanel tab={tab} onTabChange={setTab} />
}

describe("PageSettingsPanel", () => {
  afterEach(() => resetDocumentStore())

  it("applies a style without changing the document's fonts", () => {
    useDocumentStore.setState({ publishing: { accentColor: "#e11d48", style: { corners: "round" }, fontSize: 12 } })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("button", { name: /Editorial/ }))
    // Classic sets in Latin Modern; Editorial would switch to its own faces, so the current ones are kept.
    expect(useDocumentStore.getState().publishing).toEqual({ theme: "editorial", fontSize: 12, style: { bodyFont: "latin-modern", headingFont: "latin-modern" } })
  })

  it("keeps a chosen font across styles, and a new font replaces the kept one", () => {
    useDocumentStore.setState({ publishing: { fontFamily: "inter" } })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("button", { name: /Modern/ }))
    expect(useDocumentStore.getState().publishing).toEqual({ fontFamily: "inter", theme: "modern" })
    fireEvent.click(screen.getByRole("button", { name: /Editorial/ }))
    expect(useDocumentStore.getState().publishing).toEqual({ fontFamily: "inter", theme: "editorial", style: { bodyFont: "inter", headingFont: "inter" } })
  })

  it("applies a page template and removes the numbering it does not use", () => {
    useDocumentStore.setState({ publishing: { headingNumbering: "1.1", columns: 2 } })
    render(<Panel initialTab="page" />)
    fireEvent.click(screen.getByRole("radio", { name: "Article" }))
    const publishing = useDocumentStore.getState().publishing
    expect(publishing.columns).toBe(1)
    expect(publishing.headingNumbering).toBeUndefined()
    expect(screen.getByRole("radio", { name: "Article" })).toHaveAttribute("aria-checked", "true")
  })

  it("steps the font size and toggles page furniture on their tabs", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("button", { name: "Increase font size" }))
    expect(useDocumentStore.getState().publishing.fontSize).toBe(12)
    fireEvent.click(screen.getByRole("tab", { name: "Page" }))
    fireEvent.click(screen.getByRole("switch", { name: "Page numbers" }))
    expect(useDocumentStore.getState().publishing.pageNumbers).toBe(false)
  })

  it("stores the accent as a style token and hides colors unreadable on the page", () => {
    useDocumentStore.setState({ publishing: { accentColor: "#1d4ed8" } })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("radio", { name: "#059669" }))
    expect(useDocumentStore.getState().publishing).toEqual({ style: { accent: "#059669" } })
    // Amber is too light for white paper.
    expect(screen.queryByRole("radio", { name: "#fbbf24" })).toBeNull()
  })

  it("writes the watermark when the field is left, not per keystroke", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="page" />)
    const field = screen.getByLabelText("Watermark")
    fireEvent.change(field, { target: { value: "DRAFT" } })
    expect(useDocumentStore.getState().publishing.watermark).toBeUndefined()
    fireEvent.blur(field)
    expect(useDocumentStore.getState().publishing.watermark).toBe("DRAFT")
  })
})

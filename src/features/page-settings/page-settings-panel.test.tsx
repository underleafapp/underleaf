import { afterEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { PageSettingsPanel } from "./page-settings-panel"

describe("PageSettingsPanel", () => {
  afterEach(() => resetDocumentStore())

  it("applies a theme and drops look overrides the old one carried", () => {
    useDocumentStore.setState({ publishing: { fontFamily: "inter", accentColor: "#e11d48", style: { corners: "round" }, fontSize: 12 } })
    render(<PageSettingsPanel />)
    fireEvent.click(screen.getByRole("button", { name: /Editorial/ }))
    expect(useDocumentStore.getState().publishing).toEqual({ theme: "editorial", fontSize: 12 })
  })

  it("applies a page template and removes the numbering it does not use", () => {
    useDocumentStore.setState({ publishing: { headingNumbering: "1.1", columns: 2 } })
    render(<PageSettingsPanel />)
    fireEvent.click(screen.getByRole("radio", { name: "Article" }))
    const publishing = useDocumentStore.getState().publishing
    expect(publishing.columns).toBe(1)
    expect(publishing.headingNumbering).toBeUndefined()
    expect(screen.getByRole("radio", { name: "Article" })).toHaveAttribute("aria-checked", "true")
  })

  it("steps the font size and toggles page furniture", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<PageSettingsPanel />)
    fireEvent.click(screen.getByRole("button", { name: "Increase font size" }))
    expect(useDocumentStore.getState().publishing.fontSize).toBe(12)
    fireEvent.click(screen.getByRole("switch", { name: "Page numbers" }))
    expect(useDocumentStore.getState().publishing.pageNumbers).toBe(false)
  })

  it("stores the accent as a style token and hides colors unreadable on the page", () => {
    useDocumentStore.setState({ publishing: { accentColor: "#1d4ed8" } })
    render(<PageSettingsPanel />)
    fireEvent.click(screen.getByRole("radio", { name: "#059669" }))
    expect(useDocumentStore.getState().publishing).toEqual({ style: { accent: "#059669" } })
    // Amber is too light for white paper.
    expect(screen.queryByRole("radio", { name: "#fbbf24" })).toBeNull()
  })

  it("writes the watermark when the field is left, not per keystroke", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<PageSettingsPanel />)
    const field = screen.getByLabelText("Watermark")
    fireEvent.change(field, { target: { value: "DRAFT" } })
    expect(useDocumentStore.getState().publishing.watermark).toBeUndefined()
    fireEvent.blur(field)
    expect(useDocumentStore.getState().publishing.watermark).toBe("DRAFT")
  })
})

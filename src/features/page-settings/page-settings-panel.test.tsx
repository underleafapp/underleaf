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
const humanities = { theme: "humanities", fontSize: 12, lineSpacing: 0.65, styleRef: { id: "builtin:humanities", name: "Humanities" } }

describe("PageSettingsPanel", () => {
  afterEach(() => resetDocumentStore())

  it("names the style and marks it edited when the look changes", () => {
    useDocumentStore.setState({ publishing: { ...humanities } })
    render(<Panel initialTab="style" />)
    expect(screen.getByRole("button", { name: /Style: Humanities/ })).toBeInTheDocument()
    expect(screen.queryByText(/Edited/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Increase font size" }))
    expect(publishing()).toMatchObject({ fontSize: 13, styleRef: { id: "builtin:humanities" } })
    expect(screen.getByText(/Edited/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Revert" }))
    expect(publishing().fontSize).toBe(12)
    expect(screen.queryByText(/Edited/)).toBeNull()
  })

  it("never counts page layout as a change to the style", () => {
    useDocumentStore.setState({ publishing: { ...humanities } })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("radio", { name: "Two" }))
    expect(publishing().columns).toBe(2)
    expect(screen.queryByText(/Edited/)).toBeNull()
  })

  it("stores the accent as a style token", () => {
    useDocumentStore.setState({ publishing: { accentColor: "#1d4ed8" } })
    render(<Panel initialTab="style" />)
    fireEvent.click(screen.getByRole("radio", { name: "#059669" }))
    expect(publishing().style).toMatchObject({ accent: "#059669" })
    expect(publishing()).not.toHaveProperty("accentColor")
  })

  it("keeps header, footer and watermark one click away", () => {
    useDocumentStore.setState({ publishing: {} })
    render(<Panel initialTab="style" />)
    expect(screen.queryByLabelText("Watermark")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Header, footer and more/ }))
    const field = screen.getByLabelText("Watermark")
    fireEvent.change(field, { target: { value: "DRAFT" } })
    fireEvent.blur(field)
    expect(publishing().watermark).toBe("DRAFT")
  })

  it("has no separate Page tab", () => {
    render(<Panel initialTab="style" />)
    expect(screen.queryByRole("tab", { name: "Page" })).toBeNull()
  })
})

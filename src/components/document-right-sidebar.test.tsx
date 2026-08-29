import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

import { DocumentRightSidebar } from "./document-right-sidebar"

vi.mock("@/components/pdf-live-preview", () => ({
  PdfLivePreview: () => <div data-testid="pdf-live-preview">PDF preview</div>,
}))

vi.mock("@/components/chat-sidebar", () => ({
  ChatSidebar: () => <div data-testid="chat-sidebar">AI chat</div>,
}))

describe("DocumentRightSidebar", () => {
  const editor = {} as any

  function renderSidebar(overrides: Partial<React.ComponentProps<typeof DocumentRightSidebar>> = {}) {
    return render(
      <DocumentRightSidebar
        editor={editor}
        open
        tab="preview"
        width={480}
        onOpenChange={vi.fn()}
        onTabChange={vi.fn()}
        onWidthChange={vi.fn()}
        {...overrides}
      />,
    )
  }

  it("renders outside the editor as a desktop right rail", async () => {
    renderSidebar()

    const rail = screen.getByLabelText("Document side panel")
    expect(rail).toHaveAttribute("data-slot", "right-sidebar")
    expect(rail).toHaveAttribute("data-state", "open")
    expect(rail).toHaveStyle({ width: "480px" })
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Collapse sidebar" }).parentElement).not.toHaveClass("border-b")
    expect(screen.getByRole("button", { name: "Preview panel" })).toHaveTextContent("Preview")
    expect(await screen.findByTestId("pdf-live-preview")).toBeInTheDocument()
  })

  it("switches between PDF preview and AI chat", () => {
    const onTabChange = vi.fn()
    renderSidebar({ onTabChange })

    fireEvent.click(screen.getByRole("button", { name: "AI agent panel" }))
    expect(onTabChange).toHaveBeenCalledWith("chat")
  })

  it("collapses through the rail sidebar toggle", () => {
    const onOpenChange = vi.fn()
    renderSidebar({ onOpenChange })

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

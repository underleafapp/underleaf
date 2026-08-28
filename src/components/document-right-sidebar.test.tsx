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
    expect(await screen.findByTestId("pdf-live-preview")).toBeInTheDocument()
  })

  it("switches between PDF preview and AI chat", () => {
    const onTabChange = vi.fn()
    renderSidebar({ onTabChange })

    fireEvent.click(screen.getByRole("button", { name: "AI assistant panel" }))
    expect(onTabChange).toHaveBeenCalledWith("chat")
  })

  it("closes through the rail close button", () => {
    const onOpenChange = vi.fn()
    renderSidebar({ onOpenChange })

    fireEvent.click(screen.getByRole("button", { name: "Close side panel" }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

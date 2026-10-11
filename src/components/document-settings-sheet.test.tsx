import { describe, it, expect } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { DocumentSettingsMenu } from "./document-settings-sheet"
import { Button } from "./ui/button"

describe("DocumentSettingsMenu", () => {
  it("renders trigger button", () => {
    render(<DocumentSettingsMenu />)
    const trigger = screen.getByRole("button", { name: /document settings/i })
    expect(trigger).toBeInTheDocument()
  })

  it("renders menu content when open", () => {
    render(<DocumentSettingsMenu open={true} />)

    expect(screen.getByText("Document & PDF Settings")).toBeInTheDocument()
    expect(
      screen.getByText("Configure typography, page layout, and Typst compiler options.")
    ).toBeInTheDocument()
    expect(screen.getByText("Font Family")).toBeInTheDocument()
    expect(screen.getByText("Font Size")).toBeInTheDocument()
    expect(screen.getByText("Line Spacing")).toBeInTheDocument()
    expect(screen.getByText("Paper Size")).toBeInTheDocument()
    expect(screen.getByText("Margins")).toBeInTheDocument()
    expect(screen.getByText("Accent Color")).toBeInTheDocument()
    expect(screen.getByText("Page Numbers")).toBeInTheDocument()
    expect(screen.getByText("Running Header")).toBeInTheDocument()
    expect(screen.getByText("Document Footer")).toBeInTheDocument()
  })

  it("renders with custom children trigger", () => {
    render(
      <DocumentSettingsMenu>
        <Button>Custom Settings Trigger</Button>
      </DocumentSettingsMenu>
    )
    const customTrigger = screen.getByRole("button", { name: "Custom Settings Trigger" })
    expect(customTrigger).toBeInTheDocument()
  })
})

it('B52: the document font menu can restore Latin Modern Roman after choosing another family', async () => {
  const { useDocumentStore, resetDocumentStore } = await import('@/editor/document/store')
  const user = (await import('@testing-library/user-event')).default.setup()
  useDocumentStore.setState({ publishing: { fontFamily: 'inter' } })
  render(<DocumentSettingsMenu open />)
  await user.click(screen.getByRole('menuitem', { name: /Font Family/ }))
  const item = await screen.findByRole('menuitemradio', { name: /Latin Modern Roman.*Default/ })
  item.focus()
  await user.keyboard('{Enter}')
  expect(useDocumentStore.getState().publishing.fontFamily).toBeUndefined()
  resetDocumentStore()
})

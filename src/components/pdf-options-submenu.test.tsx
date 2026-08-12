import { describe, it, expect, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from "@/components/ui/dropdown-menu"
import { PdfOptionsSubmenu } from "./pdf-options-submenu"
import { defaultPdfOptions } from "@/lib/pdf-options"

function renderMenu(pdfOptions: Record<string, unknown> = {}) {
  const setPdfOptions = vi.fn()
  render(
    <DropdownMenu>
      <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <PdfOptionsSubmenu pdfOptions={{ ...defaultPdfOptions, ...pdfOptions }} setPdfOptions={setPdfOptions} />
      </DropdownMenuContent>
    </DropdownMenu>,
  )
  return { setPdfOptions }
}

async function openSubmenu() {
  fireEvent.click(screen.getByRole("button", { name: /^menu$/i }))
  fireEvent.click(screen.getByRole("menuitem", { name: /pdf options/i }))
}

describe("PdfOptionsSubmenu", () => {
  it("renders the PDF Options trigger", async () => {
    renderMenu()
    fireEvent.click(screen.getByRole("button", { name: /^menu$/i }))
    expect(screen.getByRole("menuitem", { name: /pdf options/i })).toBeInTheDocument()
  })

  it("opens the submenu to reveal every option", async () => {
    renderMenu()
    await openSubmenu()
    expect(screen.getByRole("menuitemcheckbox", { name: /code line numbers/i })).toBeInTheDocument()
    expect(screen.getByRole("menuitemcheckbox", { name: /syntax highlighting/i })).toBeInTheDocument()
    expect(screen.getByRole("menuitemcheckbox", { name: /page numbers/i })).toBeInTheDocument()
    expect(screen.getByRole("menuitemcheckbox", { name: /^header$/i })).toBeInTheDocument()
    expect(screen.getByRole("menuitemcheckbox", { name: /^footer$/i })).toBeInTheDocument()
  })

  it("reflects the current option values", async () => {
    renderMenu({ lineNumbers: true, syntaxHighlighting: false })
    await openSubmenu()
    expect(screen.getByRole("menuitemcheckbox", { name: /code line numbers/i })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByRole("menuitemcheckbox", { name: /syntax highlighting/i })).toHaveAttribute("aria-checked", "false")
  })

  it("toggles each option through the setter updater", async () => {
    const { setPdfOptions } = renderMenu()
    await openSubmenu()
    for (const label of [/code line numbers/i, /syntax highlighting/i, /page numbers/i, /^header$/i, /^footer$/i]) {
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: label }))
    }
    expect(setPdfOptions).toHaveBeenCalledTimes(5)
  })
})
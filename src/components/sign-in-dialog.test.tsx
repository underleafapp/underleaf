import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { SignInDialog } from "./sign-in-dialog"

describe("SignInDialog", () => {
  it("renders sign-in options when open", () => {
    render(<SignInDialog open={true} onOpenChange={vi.fn()} />)
    expect(screen.getAllByText(/sign in/i).length).toBeGreaterThan(0)
  })

  it("does not offer GitHub sign-in", () => {
    render(<SignInDialog open={true} onOpenChange={vi.fn()} />)
    expect(screen.queryByText(/github/i)).toBeNull()
  })

  it("renders the default description", () => {
    render(<SignInDialog open={true} onOpenChange={vi.fn()} />)
    expect(screen.getByText("Sign in to save and sync your documents.")).toBeInTheDocument()
  })

  it("renders a custom description", () => {
    render(<SignInDialog open={true} onOpenChange={vi.fn()} title="Sign in to download" description="Sign in to download the PDF." />)
    expect(screen.getByText("Sign in to download the PDF.")).toBeInTheDocument()
  })

  it("does not render when closed", () => {
    render(<SignInDialog open={false} onOpenChange={vi.fn()} />)
    expect(screen.queryByText(/sign in/i)).toBeNull()
  })

  it("calls onOpenChange when dismissed", async () => {
    const onOpenChange = vi.fn()
    render(<SignInDialog open={true} onOpenChange={onOpenChange} />)
    await userEvent.keyboard("{Escape}")
    expect(onOpenChange).toHaveBeenCalled()
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { SignInDialog } from "./sign-in-dialog"
import { Analytics } from "@/lib/analytics"

vi.mock("@/lib/analytics", () => ({
  Analytics: {
    signInClicked: vi.fn(),
  },
}))

describe("SignInDialog", () => {
  const originalLocation = window.location

  beforeEach(() => {
    vi.clearAllMocks()
    delete (window as any).location
    ;(window as any).location = { href: "" }
  })

  afterEach(() => {
    delete (window as any).location
    ;(window as any).location = originalLocation
  })

  it("renders when open is true", () => {
    render(<SignInDialog open={true} onOpenChange={vi.fn()} />)
    expect(screen.getByText("Sign in required to use OpenAI models")).toBeInTheDocument()
    expect(
      screen.getByText(
        /Sign in with your Google account to unlock OpenAI models/i
      )
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /sign in with google/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument()
  })

  it("supports custom title and featureName", () => {
    render(
      <SignInDialog
        open={true}
        onOpenChange={vi.fn()}
        title="Custom Sign In Title"
        featureName="Premium Feature"
      />
    )
    expect(screen.getByText("Custom Sign In Title")).toBeInTheDocument()
  })

  it("calls Analytics.signInClicked and redirects on Sign In button click", () => {
    render(<SignInDialog open={true} onOpenChange={vi.fn()} source="test_source" />)
    const signInBtn = screen.getByRole("button", { name: /sign in with google/i })
    fireEvent.click(signInBtn)

    expect(Analytics.signInClicked).toHaveBeenCalledWith("test_source")
    expect(window.location.href).toBe("/api/auth/google")
  })

  it("calls onOpenChange(false) on Cancel button click", () => {
    const onOpenChange = vi.fn()
    render(<SignInDialog open={true} onOpenChange={onOpenChange} />)
    const cancelBtn = screen.getByRole("button", { name: /cancel/i })
    fireEvent.click(cancelBtn)

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

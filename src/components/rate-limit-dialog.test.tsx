import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { RateLimitDialog } from "./rate-limit-dialog"

describe("RateLimitDialog", () => {
  const defaultProps = {
    open: true,
    onOpenChange: vi.fn(),
    plan: "anonymous",
    retryAfter: null,
    type: "kv" as const,
  }

  it("shows rate limit title and description", () => {
    render(<RateLimitDialog {...defaultProps} />)
    expect(screen.getByText("Rate Limit Reached")).toBeInTheDocument()
    expect(screen.getByText(/request limit/i)).toBeInTheDocument()
  })

  it("shows Join the waitlist button for anonymous users", () => {
    render(<RateLimitDialog {...defaultProps} />)
    expect(screen.getByRole("button", { name: /join the waitlist/i })).toBeInTheDocument()
  })

  it("does not show Join the waitlist for free users", () => {
    render(<RateLimitDialog {...defaultProps} plan="free" />)
    expect(screen.queryByRole("button", { name: /join the waitlist/i })).not.toBeInTheDocument()
  })

  it("shows Start free trial for free users", () => {
    render(<RateLimitDialog {...defaultProps} plan="free" />)
    expect(screen.getByRole("button", { name: /start free trial/i })).toBeInTheDocument()
  })

  it("shows no CTAs for premium users", () => {
    render(<RateLimitDialog {...defaultProps} plan="premium" />)
    expect(screen.queryByRole("button", { name: /join the waitlist/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /start free trial/i })).not.toBeInTheDocument()
  })

  it("shows retry button for anonymous users", () => {
    render(<RateLimitDialog {...defaultProps} />)
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument()
  })

  it("shows Try again button for premium", () => {
    render(<RateLimitDialog {...defaultProps} plan="premium" />)
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument()
  })

  it("shows countdown timer line", () => {
    render(<RateLimitDialog {...defaultProps} retryAfter={45} />)
    expect(screen.getByText(/retry available in/i)).toBeInTheDocument()
  })

  it("disables retry button during countdown", () => {
    render(<RateLimitDialog {...defaultProps} retryAfter={45} />)
    const retryBtn = screen.getByRole("button", { name: /retry/i })
    expect(retryBtn).toBeDisabled()
  })

  it("hides countdown when retryAfter is null", () => {
    const { rerender } = render(<RateLimitDialog {...defaultProps} retryAfter={10} />)
    expect(screen.getByText(/retry available in/i)).toBeInTheDocument()

    rerender(<RateLimitDialog {...defaultProps} retryAfter={null} />)
    expect(screen.queryByText(/retry available in/i)).not.toBeInTheDocument()
  })

  it("shows both_models title and description", () => {
    render(<RateLimitDialog {...defaultProps} type="both_models" />)
    expect(screen.getByText("All AI Models Unavailable")).toBeInTheDocument()
    expect(screen.getByText(/both.*models/i)).toBeInTheDocument()
  })

  it("shows model rate limit correctly", () => {
    render(<RateLimitDialog {...defaultProps} type="model" />)
    expect(screen.getByText("Rate Limit Reached")).toBeInTheDocument()
  })

  it("does not render when open is false", () => {
    const { container } = render(<RateLimitDialog {...defaultProps} open={false} />)
    expect(container.firstChild).toBeNull()
  })

  it("resets countdown when retryAfter changes via rerender", () => {
    const { rerender } = render(<RateLimitDialog {...defaultProps} retryAfter={60} />)
    expect(screen.getByText(/retry available in/i)).toBeInTheDocument()

    rerender(<RateLimitDialog {...defaultProps} retryAfter={30} />)
    expect(screen.getByText(/retry available in/i)).toBeInTheDocument()
  })
})

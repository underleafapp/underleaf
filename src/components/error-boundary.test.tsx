import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { ErrorBoundary } from "./error-boundary"

vi.mock("@/lib/report-error", () => ({
  reportError: vi.fn(),
}))

const GoodChild = () => <div>All good</div>
const BadChild = () => { throw new Error("internal path /private/config and secret token") }

describe("ErrorBoundary", () => {
  it("renders children when no error", () => {
    render(
      <ErrorBoundary>
        <GoodChild />
      </ErrorBoundary>,
    )
    expect(screen.getByText("All good")).toBeInTheDocument()
  })

  it("renders error fallback when child throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <BadChild />
      </ErrorBoundary>,
    )
    expect(screen.getByText(/something went wrong/i)).toBeInTheDocument()
    expect(screen.queryByText(/private\/config/)).not.toBeInTheDocument()
    expect(screen.queryByText(/error details/i)).not.toBeInTheDocument()
    vi.restoreAllMocks()
  })
})

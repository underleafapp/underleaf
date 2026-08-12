import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const mockNavigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}))

import { NotFoundPage } from "./not-found"

describe("NotFoundPage", () => {
  it("renders the 404 heading and message", () => {
    render(<NotFoundPage />)
    expect(screen.getByText("404")).toBeInTheDocument()
    expect(screen.getByText("Page not found")).toBeInTheDocument()
    expect(screen.getByText(/doesn't exist or has been moved/i)).toBeInTheDocument()
  })

  it("navigates home when the go home button is clicked", async () => {
    const user = userEvent.setup()
    render(<NotFoundPage />)
    await user.click(screen.getByRole("button", { name: /go home/i }))
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/" })
  })
})
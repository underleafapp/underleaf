import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const mockNavigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}))

import { NotFoundPage } from "./not-found"

describe("NotFoundPage", () => {

  it("navigates home when the go home button is clicked", async () => {
    const user = userEvent.setup()
    render(<NotFoundPage />)
    await user.click(screen.getByRole("button", { name: /go home/i }))
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/" })
  })
})
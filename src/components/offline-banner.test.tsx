import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, act } from "@testing-library/react"
import { OfflineBanner } from "./offline-banner"

describe("OfflineBanner", () => {
  beforeEach(() => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)
  })

  it("does not render when online", () => {
    const { container } = render(<OfflineBanner />)
    expect(container.firstChild).toBeNull()
  })

  it("renders when offline", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    render(<OfflineBanner />)
    expect(screen.getByText(/offline/i)).toBeInTheDocument()
  })
})

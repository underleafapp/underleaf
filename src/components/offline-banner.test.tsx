import { describe, it, expect, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import { OfflineBanner } from "./offline-banner"
import { createFakeOnlinePort } from "@/test/fake-online-port"

describe("OfflineBanner", () => {
  const onlinePort = createFakeOnlinePort(true)

  beforeEach(() => {
    onlinePort.setOnline(true)
  })

  it("does not render when online", () => {
    const { container } = render(<OfflineBanner onlinePort={onlinePort} />)
    expect(container.firstChild).toBeNull()
  })

  it("renders when offline", () => {
    onlinePort.setOnline(false)
    render(<OfflineBanner onlinePort={onlinePort} />)
    expect(screen.getByText(/offline/i)).toBeInTheDocument()
  })
})

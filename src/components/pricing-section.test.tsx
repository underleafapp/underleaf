import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { TIERS, PricingSection } from "./pricing-section"

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null }),
}))

vi.mock("sonner", () => ({
  toast: { info: vi.fn() },
}))

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
}))

function mockCanvas2d() {
  const ctx = {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillStyle: "",
    globalAlpha: 1,
    scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
  return ctx
}

describe("TIERS", () => {
  it("exposes three tiers", () => {
    expect(TIERS.map((t) => t.id)).toEqual(["free", "premium", "ultra"])
  })

  it("marks premium as the highlighted tier", () => {
    const premium = TIERS.find((t) => t.id === "premium")!
    expect(premium.highlighted).toBe(true)
    expect(TIERS.filter((t) => t.highlighted)).toHaveLength(1)
  })

  it("gives every tier a name, price, and non-empty features", () => {
    for (const tier of TIERS) {
      expect(tier.name.length).toBeGreaterThan(0)
      expect(tier.price.length).toBeGreaterThan(0)
      expect(tier.features.length).toBeGreaterThan(0)
    }
  })
})

describe("PricingSection", () => {
  it("renders every tier name, price, and a call to action", () => {
    mockCanvas2d()
    render(<PricingSection />)
    for (const tier of TIERS) {
      expect(screen.getByText(tier.name)).toBeInTheDocument()
      expect(screen.getByText(tier.price)).toBeInTheDocument()
    }
    expect(screen.getByText(/sign in/i)).toBeInTheDocument()
    expect(screen.getByText(/coming soon/i)).toBeInTheDocument()
    expect(screen.getByText(/most popular/i)).toBeInTheDocument()
    vi.restoreAllMocks()
  })
})
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest"
import { redirect } from "@tanstack/react-router"

vi.mock("@/components/landing/landing-nav", () => ({ LandingNav: () => null }))
vi.mock("@/components/landing/landing-hero", () => ({ LandingHero: () => null }))
vi.mock("@/components/landing/start-cta", () => ({ StartCta: () => null }))

const mockNavigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({ options }),
  useNavigate: () => mockNavigate,
  redirect: vi.fn(),
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
  lazyRouteComponent: (fn: any) => fn,
}))

const { mockIsDesktop, mockGetInitialAuthCheck } = vi.hoisted(() => ({
  mockIsDesktop: vi.fn(() => false),
  mockGetInitialAuthCheck: vi.fn(),
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: mockIsDesktop,
  isMacOS: vi.fn(() => false),
}))

vi.mock("@/lib/auth", () => ({
  getInitialAuthCheck: mockGetInitialAuthCheck,
}))

const mockRedirect = vi.mocked(redirect)

describe("landing route beforeLoad", () => {
  let load: () => Promise<void>

  beforeAll(async () => {
    const mod = await import("./index")
    load = mod.Route.options.beforeLoad as () => Promise<void>
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockIsDesktop.mockReturnValue(false)
    mockGetInitialAuthCheck.mockResolvedValue(null)
  })

  it("redirects desktop users to the documents page", async () => {
    mockIsDesktop.mockReturnValue(true)

    await expect(load()).rejects.toBeUndefined()
    expect(mockRedirect).toHaveBeenCalledWith({ to: "/home" })
    expect(mockGetInitialAuthCheck).not.toHaveBeenCalled()
  })

  it("redirects authenticated users to the documents page", async () => {
    mockGetInitialAuthCheck.mockResolvedValue({ id: "u1" } as any)

    await expect(load()).rejects.toBeUndefined()
    expect(mockRedirect).toHaveBeenCalledWith({ to: "/home" })
  })

  it("lets anonymous visitors view the landing page", async () => {
    await expect(load()).resolves.toBeUndefined()
    expect(mockRedirect).not.toHaveBeenCalled()
  })
})

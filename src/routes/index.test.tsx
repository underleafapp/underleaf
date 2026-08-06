import { describe, it, expect, vi, beforeEach } from "vitest"
import { redirect } from "@tanstack/react-router"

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
  beforeEach(() => {
    vi.clearAllMocks()
    mockIsDesktop.mockReturnValue(false)
    mockGetInitialAuthCheck.mockResolvedValue(null)
  })

  async function beforeLoad() {
    const mod = await import("./index")
    return mod.Route.options.beforeLoad as () => Promise<void>
  }

  it("redirects desktop users straight to the editor", async () => {
    mockIsDesktop.mockReturnValue(true)
    const load = await beforeLoad()

    await expect(load()).rejects.toBeUndefined()
    expect(mockRedirect).toHaveBeenCalledWith({ to: "/new", search: { draft: undefined } })
    expect(mockGetInitialAuthCheck).not.toHaveBeenCalled()
  })

  it("redirects authenticated users to the documents page", async () => {
    mockGetInitialAuthCheck.mockResolvedValue({ id: "u1" } as any)
    const load = await beforeLoad()

    await expect(load()).rejects.toBeUndefined()
    expect(mockRedirect).toHaveBeenCalledWith({ to: "/home" })
  })

  it("lets anonymous visitors view the landing page", async () => {
    const load = await beforeLoad()

    await expect(load()).resolves.toBeUndefined()
    expect(mockRedirect).not.toHaveBeenCalled()
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import { AuthProvider, useAuth, getInitialAuthCheck, resetInitialAuthCheck } from "./auth"
import { useAuthStore } from "./auth-store"

function TestComponent() {
  const auth = useAuth()
  return (
    <div>
      <span data-testid="loading">{auth.loading.toString()}</span>
      <span data-testid="user-id">{auth.effectiveUserId}</span>
      <span data-testid="user">{auth.user ? auth.user.email : "null"}</span>
    </div>
  )
}

function renderWithAuth() {
  return render(
    <AuthProvider>
      <TestComponent />
    </AuthProvider>,
  )
}

describe("AuthProvider", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      json: () => Promise.resolve({ user: null }),
      ok: true,
    } as any)
    localStorage.clear()
  })

  it("provides unauthenticated state initially", async () => {
    renderWithAuth()
    await waitFor(() => {
      expect(screen.getByTestId("user").textContent).toBe("null")
    })
  })

  it("provides effectiveUserId from utils", async () => {
    renderWithAuth()
    await waitFor(() => {
      expect(screen.getByTestId("user-id").textContent).toBeTruthy()
    })
  })

  it("sets loading to false after initialization", async () => {
    renderWithAuth()
    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false")
    })
  })

  it("fetches authenticated user when available", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      json: () => Promise.resolve({ user: { id: "123", email: "test@test.com", name: "Test", avatar_url: null, plan: "free" } }),
      ok: true,
    } as any)
    renderWithAuth()
    await waitFor(() => {
      expect(screen.getByTestId("user").textContent).toBe("test@test.com")
    })
  })
})

describe("useAuth", () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null, loading: false, effectiveUserId: "" })
  })

  it("returns default state when used outside AuthProvider", () => {
    render(<TestComponent />)
    expect(screen.getByTestId("user").textContent).toBe("null")
  })
})

describe("getInitialAuthCheck", () => {
  beforeEach(() => {
    resetInitialAuthCheck()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    delete (window as any).underleafDesktop
  })

  it("returns the user for a successful response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ user: { id: "123", email: "test@test.com", name: "Test", avatar_url: null, plan: "free" } }),
    } as any)

    await expect(getInitialAuthCheck()).resolves.toMatchObject({ id: "123", email: "test@test.com" })
  })

  it("returns null for a non-OK response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, status: 500 } as any)

    await expect(getInitialAuthCheck()).resolves.toBeNull()
  })

  it("returns null when the request rejects", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network down"))

    await expect(getInitialAuthCheck()).resolves.toBeNull()
  })

  it("caches successful results so repeated calls only fetch once", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ user: { id: "123", email: "a@b.c", name: null, avatar_url: null, plan: "free" } }),
    } as any)

    const first = await getInitialAuthCheck()
    const second = await getInitialAuthCheck()

    expect(first).not.toBeNull()
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("does not cache failures, so a later call re-fetches", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ user: { id: "456", email: "retry@b.c", name: null, avatar_url: null, plan: "free" } }),
      } as any)

    await expect(getInitialAuthCheck()).resolves.toBeNull()
    await expect(getInitialAuthCheck()).resolves.toMatchObject({ id: "456" })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("uses the configured API origin and includes cookies in desktop mode", async () => {
    ;(window as any).underleafDesktop = {}
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ user: null }),
    } as any)

    await getInitialAuthCheck()

    expect(fetchMock).toHaveBeenCalledWith("https://underleaf.xyz/api/auth/me", {
      credentials: "include",
    })
  })
})

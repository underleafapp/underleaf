import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import { AuthProvider, useAuth } from "./auth"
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
    useAuthStore.setState({ user: null, loading: false, isNewUser: false, waitlist: null, effectiveUserId: "" })
  })

  it("returns default state when used outside AuthProvider", () => {
    render(<TestComponent />)
    expect(screen.getByTestId("user").textContent).toBe("null")
  })
})

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const confirmAction = vi.hoisted(() => vi.fn(async () => true))
vi.mock("@/lib/native-ui", () => ({ confirmAction }))

import { AccountSettings } from "./account-settings"

const plan = { id: "AbCdEfGhIjKlMnOp", title: "Plan", url: "https://underleaf.xyz/s/AbCdEfGhIjKlMnOp", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", path: "/docs/Plan.underleaf" }

function installApp(signedIn = true) {
  const out = { signedIn: false, server: "https://underleaf.xyz" }
  const app = {
    account: {
      status: vi.fn(async () => (signedIn ? { signedIn: true, email: "ada@example.com", name: "Ada", server: "https://underleaf.xyz" } : out)),
      signIn: vi.fn(), signOut: vi.fn(async () => out), delete: vi.fn(async () => out),
    },
    share: { list: vi.fn(async () => ({ shares: [plan] })), turnOff: vi.fn(async () => ({ id: plan.id, shared: false })) },
  }
  ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = app
  return app
}

beforeEach(() => { confirmAction.mockResolvedValue(true) })
afterEach(() => { delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ })

describe("Settings > Account", () => {
  it("lists the links and turns one off after asking", async () => {
    const app = installApp()
    render(<AccountSettings />)
    expect(await screen.findByRole("link", { name: "Plan" })).toHaveAttribute("href", plan.url)
    confirmAction.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole("button", { name: "Turn off the link to Plan" }))
    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce())
    expect(app.share.turnOff).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Turn off the link to Plan" }))
    expect(await screen.findByText(/No links yet/)).toBeInTheDocument()
    expect(app.share.turnOff).toHaveBeenCalledWith(plan.id)
  })

  it("deletes the account after asking", async () => {
    const app = installApp()
    render(<AccountSettings />)
    fireEvent.click(await screen.findByRole("button", { name: "Delete…" }))
    expect(await screen.findByText("Not signed in")).toBeInTheDocument()
    expect(app.account.delete).toHaveBeenCalledOnce()
    expect(screen.queryByText("Shared links")).not.toBeInTheDocument()
  })

  it("offers another try when the links can't be read", async () => {
    const app = installApp()
    app.share.list.mockRejectedValueOnce("underleaf.xyz could not be reached.")
    render(<AccountSettings />)
    expect(await screen.findByRole("alert")).toHaveTextContent("underleaf.xyz could not be reached.")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("link", { name: "Plan" })).toBeInTheDocument()
  })
})

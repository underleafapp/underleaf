import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ShareButton } from "./share-button"

function installApp() {
  let signedIn = false
  let shared = false
  const app = {
    account: {
      status: vi.fn(async () => (signedIn ? { signedIn: true, email: "ada@example.com", name: "Ada", server: "https://underleaf.xyz" } : { signedIn: false, server: "https://underleaf.xyz" })),
      signIn: vi.fn(async () => { signedIn = true; return app.account.status() }),
      signOut: vi.fn(async () => { signedIn = false; return app.account.status() }),
    },
    share: {
      status: vi.fn(async () => (shared ? { shared: true, id: "AbCdEfGhIjKlMnOp", url: "https://underleaf.xyz/s/AbCdEfGhIjKlMnOp" } : { shared: false })),
      publish: vi.fn(async () => { const updated = shared; shared = true; return { shared: true, id: "AbCdEfGhIjKlMnOp", url: "https://underleaf.xyz/s/AbCdEfGhIjKlMnOp", updated } }),
      unpublish: vi.fn(async () => { shared = false; return { shared: false } }),
    },
  }
  ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = app
  return app
}

afterEach(() => { delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ })

describe("Share", () => {
  it("is not shown outside the app", () => {
    const { container } = render(<ShareButton documentPath="/docs/plan.underleaf" saveNow={async () => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("signs in, saves, shares, updates and turns the link off", async () => {
    const app = installApp()
    const saveNow = vi.fn(async () => {})
    render(<ShareButton documentPath="/docs/plan.underleaf" saveNow={saveNow} />)
    fireEvent.click(screen.getByRole("button", { name: "Share" }))

    fireEvent.click(await screen.findByRole("button", { name: /Sign in with Google/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Create link" }))
    await waitFor(() => expect(app.share.publish).toHaveBeenCalledWith("/docs/plan.underleaf"))
    expect(saveNow).toHaveBeenCalled()
    expect(await screen.findByLabelText("Share link")).toHaveValue("https://underleaf.xyz/s/AbCdEfGhIjKlMnOp")
    expect(screen.getByText(/Signed in as ada@example.com/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /Update link/ }))
    await waitFor(() => expect(app.share.publish).toHaveBeenCalledTimes(2))
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true)
    fireEvent.click(screen.getByRole("button", { name: /Turn off link/ }))
    expect(await screen.findByRole("button", { name: "Create link" })).toBeInTheDocument()
    expect(confirm).toHaveBeenCalled()
    confirm.mockRestore()
  })

  it("shows what went wrong", async () => {
    const app = installApp()
    app.account.signIn.mockRejectedValueOnce("Sign-in was cancelled.")
    render(<ShareButton documentPath="/docs/plan.underleaf" saveNow={async () => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Share" }))
    fireEvent.click(await screen.findByRole("button", { name: /Sign in with Google/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in was cancelled.")
  })

  it("offers another try when the account can't be checked", async () => {
    const app = installApp()
    app.account.status.mockRejectedValueOnce("underleaf.xyz could not be reached.")
    render(<ShareButton documentPath="/docs/plan.underleaf" saveNow={async () => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Share" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("underleaf.xyz could not be reached.")
    expect(screen.queryByText(/Checking your account/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("button", { name: /Sign in with Google/ })).toBeInTheDocument()
  })
})

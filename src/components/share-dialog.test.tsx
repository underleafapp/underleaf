import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ShareDialog } from "./share-dialog"

const mockListShares = vi.fn()
const mockAddShare = vi.fn()
const mockCreateLinkShare = vi.fn()

vi.mock("@/lib/sharing", () => ({
  listShares: (...args: unknown[]) => mockListShares(...args),
  addShare: (...args: unknown[]) => mockAddShare(...args),
  updateShare: vi.fn().mockResolvedValue(undefined),
  removeShare: vi.fn().mockResolvedValue(undefined),
  createLinkShare: (...args: unknown[]) => mockCreateLinkShare(...args),
  removeLinkShare: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
  mockListShares.mockResolvedValue([])
})

function renderDialog(props = {}) {
  return render(
    <ShareDialog
      open={true}
      onOpenChange={vi.fn()}
      draftId="draft-1"
      {...props}
    />,
  )
}

describe("ShareDialog", () => {
  it("loads shares on mount", () => {
    renderDialog()
    expect(mockListShares).toHaveBeenCalledWith("draft-1")
  })

  it("shows add people section", () => {
    renderDialog()
    expect(screen.getByPlaceholderText("colleague@example.com")).toBeInTheDocument()
    expect(screen.getByText("Invite")).toBeInTheDocument()
  })

  it("disables invite button when email is empty", () => {
    renderDialog()
    expect(screen.getByText("Invite")).toBeDisabled()
  })

  it("enables invite button when email is entered", async () => {
    const user = userEvent.setup()
    renderDialog()
    const input = screen.getByPlaceholderText("colleague@example.com")
    await user.type(input, "test@example.com")
    expect(screen.getByText("Invite")).toBeEnabled()
  })

  it("shows link share section", () => {
    renderDialog()
    expect(screen.getByText("Share via link")).toBeInTheDocument()
    expect(screen.getByText("Create link")).toBeInTheDocument()
  })

  it("calls addShare when invite is clicked", async () => {
    mockAddShare.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    renderDialog()

    const input = screen.getByPlaceholderText("colleague@example.com")
    await user.type(input, "test@example.com")
    await user.click(screen.getByText("Invite"))

    expect(mockAddShare).toHaveBeenCalledWith("draft-1", "test@example.com", "edit")
  })

  it("shows error toast when addShare fails", async () => {
    const { toast } = await import("sonner")
    mockAddShare.mockResolvedValue({ success: false, error: "User not found" })
    const user = userEvent.setup()
    renderDialog()

    await user.type(screen.getByPlaceholderText("colleague@example.com"), "test@example.com")
    await user.click(screen.getByText("Invite"))

    expect(toast.error).toHaveBeenCalledWith("User not found")
  })

  it("creates link share", async () => {
    mockCreateLinkShare.mockResolvedValue({ success: true, token: "token-123" })
    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByText("Create link"))
    expect(mockCreateLinkShare).toHaveBeenCalledWith("draft-1", "view")
  })

  it("calls removeLinkShare when remove link is clicked", async () => {
    const { removeLinkShare } = await import("@/lib/sharing")
    mockListShares.mockResolvedValue([
      { id: "s1", user: null, permission: "view", token: "token-123" },
    ])
    const user = userEvent.setup()
    renderDialog()

    const removeBtn = await screen.findByTestId("remove-link-button")
    await user.click(removeBtn)
    expect(removeLinkShare).toHaveBeenCalledWith("draft-1")
  })

  it("copies link to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    if (navigator.clipboard) {
      Object.defineProperty(navigator.clipboard, "writeText", { value: writeText, configurable: true })
    } else {
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    }

    mockListShares.mockResolvedValue([
      { id: "s1", user: null, permission: "view", token: "token-123" },
    ])
    mockCreateLinkShare.mockResolvedValue({ success: true, token: "token-123" })
    const user = userEvent.setup()
    renderDialog()

    const copyBtn = await screen.findByText("Copy")
    await user.click(copyBtn)
    expect(writeText).toHaveBeenCalled()
    expect(writeText.mock.calls[0][0]).toContain("token-123")
  })
})
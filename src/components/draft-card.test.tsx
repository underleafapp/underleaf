import { describe, expect, it, vi, beforeEach } from "vitest"
import { render, screen, waitFor, fireEvent, createEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { DraftCard } from "./draft-card"
import type { DraftMeta } from "@/editor/document/repository"
import { loadDraftPreview } from "@/lib/draft-preview"

vi.mock("@/lib/draft-preview", () => ({
  loadDraftPreview: vi.fn(),
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children, ...props }: { children: ReactNode; [key: string]: unknown }) => <button type="button" {...props}>{children}</button>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: (event: React.MouseEvent) => void }) => <button type="button" onClick={onClick}>{children}</button>,
  DropdownMenuSeparator: () => <hr />,
}))

const mockLoadDraftPreview = vi.mocked(loadDraftPreview)
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const Wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>

const draft: DraftMeta = {
  id: "draft-1",
  title: "Quarterly report",
  updatedAt: Date.now(),
  nodeCount: 3,
}

function renderCard(overrides: Partial<React.ComponentProps<typeof DraftCard>> = {}) {
  const props: React.ComponentProps<typeof DraftCard> = {
    draft,
    isSelected: false,
    selectionMode: false,
    onOpen: vi.fn(),
    onToggleSelect: vi.fn(),
    onRename: vi.fn(),
    onMoveToFolder: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  }
  return { ...render(<Wrapper><DraftCard {...props} /></Wrapper>), props }
}

beforeEach(() => {
  queryClient.clear()
  vi.clearAllMocks()
  mockLoadDraftPreview.mockResolvedValue({
    items: [
      { kind: "heading", label: "Heading", text: "Revenue overview" },
      { kind: "body", label: "Paragraph", text: "Real document content appears here." },
    ],
  })
})

describe("DraftCard", () => {
  it("renders real preview content loaded through the lightweight preview query", async () => {
    renderCard()

    await waitFor(() => expect(screen.getByText("Revenue overview")).toBeInTheDocument())
    expect(screen.getByText("Real document content appears here.")).toBeInTheDocument()
    expect(mockLoadDraftPreview).toHaveBeenCalledWith("draft-1")
  })

  it("shows and toggles the selection checkbox", async () => {
    const user = userEvent.setup()
    const { props } = renderCard({ selectionMode: true })
    const checkbox = screen.getByRole("checkbox", { name: "Select Quarterly report" })

    expect(checkbox).not.toBeChecked()
    await user.click(checkbox)
    expect(props.onToggleSelect).toHaveBeenCalledTimes(1)
  })

  it("routes dropdown actions to the provided callbacks", async () => {
    const user = userEvent.setup()
    const { props } = renderCard()

    await user.click(screen.getByRole("button", { name: "Rename" }))
    await user.click(screen.getByRole("button", { name: "Move to..." }))
    await user.click(screen.getByRole("button", { name: "Duplicate" }))
    await user.click(screen.getByRole("button", { name: "Delete" }))

    expect(props.onRename).toHaveBeenCalledTimes(1)
    expect(props.onMoveToFolder).toHaveBeenCalledTimes(1)
    expect(props.onDuplicate).toHaveBeenCalledTimes(1)
    expect(props.onDelete).toHaveBeenCalledTimes(1)
  })

  it("emits the draft id for folder drag and drop", () => {
    const { container } = renderCard()
    const card = container.querySelector('[draggable="true"]')
    expect(card).not.toBeNull()
    const dataTransfer = { setData: vi.fn(), effectAllowed: "" }

    const event = createEvent.dragStart(card!)
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer })
    fireEvent(card!, event)

    expect(dataTransfer.setData).toHaveBeenCalledWith("application/x-underleaf-draft-id", "draft-1")
    expect(dataTransfer.effectAllowed).toBe("move")
  })

  it("does not trigger onOpen when keyboard events bubble from child buttons", () => {
    const { props, container } = renderCard()
    const renameButton = screen.getByRole("button", { name: "Rename" })
    fireEvent.keyDown(renameButton, { key: "Enter" })
    expect(props.onOpen).not.toHaveBeenCalled()

    const card = container.querySelector('[role="button"]')!
    fireEvent.keyDown(card, { key: "Enter" })
    expect(props.onOpen).toHaveBeenCalledTimes(1)
  })
})

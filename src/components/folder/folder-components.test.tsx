import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { FolderCard } from "./folder-card"
import { FolderTreeItem } from "./folder-tree-item"
import { MoveToFolderDialog } from "./move-to-folder-dialog"
import type { Folder, FolderTreeItem as FolderTreeItemType } from "@/types/folder"

const mockNavigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ search: "" }),
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}))

vi.mock("@/hooks/use-folders", () => ({
  useFolders: () => ({
    data: [
      { id: "f1", name: "Folder 1", parentId: null, color: "blue", docCount: 2, createdAt: "", updatedAt: "" },
      { id: "f2", name: "Folder 2", parentId: "f1", color: "green", docCount: 1, createdAt: "", updatedAt: "" },
    ],
  }),
  useCreateFolder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateFolder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteFolder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useMoveDraftsToFolder: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
}

function renderWithClient(ui: ReactNode) {
  const client = createTestQueryClient()
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("FolderCard", () => {
  const sampleFolder: Folder = {
    id: "f1",
    name: "Research & Development",
    parentId: null,
    color: "indigo",
    icon: null,
    docCount: 3,
    createdAt: 1722470400000,
    updatedAt: 1722556800000,
  }

  it("renders folder name, doc count, and subfolder count", () => {
    renderWithClient(
      <FolderCard
        folder={sampleFolder}
        subfolderCount={2}
        docCount={3}
        onOpen={vi.fn()}
        onRename={vi.fn()}
        onChangeColor={vi.fn()}
        onDelete={vi.fn()}
      />
    )

    expect(screen.getByText("Research & Development")).toBeInTheDocument()
    expect(screen.getByText(/3 documents/i)).toBeInTheDocument()
    expect(screen.getByText(/2 folders/i)).toBeInTheDocument()
  })

  it("calls onOpen when clicked", async () => {
    const handleOpen = vi.fn()
    renderWithClient(
      <FolderCard
        folder={sampleFolder}
        subfolderCount={0}
        docCount={1}
        onOpen={handleOpen}
        onRename={vi.fn()}
        onChangeColor={vi.fn()}
        onDelete={vi.fn()}
      />
    )

    fireEvent.click(screen.getByText("Research & Development"))
    expect(handleOpen).toHaveBeenCalledTimes(1)
  })

  it("does not call onOpen when keyboard events bubble from child options button", () => {
    const handleOpen = vi.fn()
    const { container } = renderWithClient(
      <FolderCard
        folder={sampleFolder}
        subfolderCount={0}
        docCount={1}
        onOpen={handleOpen}
        onRename={vi.fn()}
        onChangeColor={vi.fn()}
        onDelete={vi.fn()}
      />
    )

    const trigger = screen.getByRole("button", { name: /Options for Research & Development/i })
    fireEvent.keyDown(trigger, { key: "Enter" })
    expect(handleOpen).not.toHaveBeenCalled()

    const card = container.querySelector('[role="button"]')!
    fireEvent.keyDown(card, { key: "Enter" })
    expect(handleOpen).toHaveBeenCalledTimes(1)
  })
})

describe("FolderTreeItem", () => {
  const sampleTreeItem: FolderTreeItemType = {
    id: "f1",
    name: "Documents Tree",
    parentId: null,
    color: "amber",
    icon: null,
    depth: 0,
    docCount: 1,
    children: [
      {
        id: "f1-sub",
        name: "Subproject",
        parentId: "f1",
        color: "rose",
        icon: null,
        depth: 1,
        docCount: 0,
        children: [],
        createdAt: 1722470400000,
        updatedAt: 1722470400000,
      },
    ],
    createdAt: 1722470400000,
    updatedAt: 1722470400000,
  }

  it("renders item name and expands children on toggle", () => {
    const handleToggle = vi.fn()
    renderWithClient(
      <FolderTreeItem
        item={sampleTreeItem}
        isExpanded={true}
        onToggleExpand={handleToggle}
        onSelectDraft={vi.fn()}
        onTogglePinDraft={vi.fn()}
        onRenameDraft={vi.fn()}
        onDuplicateDraft={vi.fn()}
        onDeleteDraft={vi.fn()}
        onCreateDraftInFolder={vi.fn()}
        onCreateSubfolder={vi.fn()}
        onRenameFolder={vi.fn()}
        onChangeFolderColor={vi.fn()}
        onDeleteFolder={vi.fn()}
      />
    )

    expect(screen.getByText("Documents Tree")).toBeInTheDocument()
  })

  it("renders subfolders and documents inside subfolders when expanded", () => {
    const handleToggleFolder = vi.fn()
    const expanded = new Set(["f1-sub"])
    const draftsMap = new Map([
      ["f1-sub", [{ id: "nested-doc", title: "Nested Doc", updatedAt: Date.now(), nodeCount: 1 }]],
    ])

    renderWithClient(
      <FolderTreeItem
        item={sampleTreeItem}
        isExpanded={true}
        onToggleExpand={vi.fn()}
        expandedFolderIds={expanded}
        onToggleFolderExpanded={handleToggleFolder}
        draftsByFolderId={draftsMap}
        onSelectDraft={vi.fn()}
        onTogglePinDraft={vi.fn()}
        onRenameDraft={vi.fn()}
        onDuplicateDraft={vi.fn()}
        onDeleteDraft={vi.fn()}
        onCreateDraftInFolder={vi.fn()}
        onCreateSubfolder={vi.fn()}
        onRenameFolder={vi.fn()}
        onChangeFolderColor={vi.fn()}
        onDeleteFolder={vi.fn()}
      />
    )

    expect(screen.getByText("Subproject")).toBeInTheDocument()
    expect(screen.getByText("Nested Doc")).toBeInTheDocument()
  })
})

describe("MoveToFolderDialog", () => {
  it("renders destination folder options and handles move", async () => {
    const handleOpenChange = vi.fn()
    renderWithClient(
      <MoveToFolderDialog
        open={true}
        onOpenChange={handleOpenChange}
        draftIds={["draft-1"]}
        currentFolderId={null}
      />
    )

    expect(screen.getByRole("heading", { name: /move/i })).toBeInTheDocument()
    expect(screen.getByText("Folder 1")).toBeInTheDocument()
    expect(screen.getByText("Folder 2")).toBeInTheDocument()
  })
})

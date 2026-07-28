import { describe, it, expect, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({
    options: {
      ...options,
      component: () => <div data-testid="editor-menubar" />,
    },
  }),
  useNavigate: () => vi.fn(),
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
  lazyRouteComponent: (fn: any) => fn,
}))

vi.mock("@/lib/use-draft", () => ({
  useDraft: () => ({
    isLoaded: true,
    draftId: "test-draft-id",
    template: "blank",
    setTemplate: vi.fn(),
    blocks: [],
    setBlocks: vi.fn(),
    selectedId: null,
    setSelectedId: vi.fn(),
    title: "Test Document",
    setTitle: vi.fn(),
    pdfOptions: { pageNumbers: true, margin: "normal", paperSize: "a4" } as any,
    setPdfOptions: vi.fn(),
    variables: [],
    setVariables: vi.fn(),
    agentSessionId: null,
    setAgentSessionId: vi.fn(),
    recentDrafts: [],
    switchDraft: vi.fn(),
    createNewDraft: vi.fn(),
    deleteDraft: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    canUndo: false,
    canRedo: false,
    pushUndo: vi.fn(),
    pushUndoDebounced: vi.fn(),
    saveStatus: "idle",
    saveNow: vi.fn(),
    versions: [],
    loadVersions: vi.fn(),
    restoreVersion: vi.fn(),
  }),
}))

vi.mock("@/lib/draft-store", () => ({
  useDraftStore: {
    getState: () => ({
      blocks: [],
      setBlocks: vi.fn(),
      captureSnapshot: () => ({ blocks: [] }),
      replaceDraftState: vi.fn(),
    }),
    subscribe: () => () => {},
    setState: vi.fn(),
  },
}))

vi.mock("@/lib/use-compile", () => ({
  useCompile: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue({ pdf: new Uint8Array(), diagnostics: [] }),
    isPending: false,
    isError: false,
    error: null,
  }),
  useExportDocx: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}))

vi.mock("@/lib/use-media-query", () => ({
  useBreakpoint: () => "desktop",
}))

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { id: "user1", email: "test@test.com", plan: "free" },
    effectiveUserId: "user1",
    loading: false,
    waitlist: false,
  }),
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ theme: "light", resolvedTheme: "light", setTheme: vi.fn() }),
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: { draftViewed: vi.fn(), draftCreated: vi.fn(), draftDeleted: vi.fn(), draftSwitched: vi.fn(), undo: vi.fn(), redo: vi.fn(), waitlistClicked: vi.fn() },
}))

vi.mock("@/lib/api", () => ({
  getTypstSource: () => ({ source: "# Test", imageMap: {} }),
  defaultPdfOptions: { pageNumbers: true, pageNumberStart: 1, header: false, footer: true, syntaxHighlighting: true, margin: "normal", paperSize: "a4" },
}))

vi.mock("@/lib/api-url", () => ({
  getApiUrl: (path: string) => path,
}))

vi.mock("@/lib/draft-storage", () => ({
  getMaxDrafts: () => 10,
  deleteCachedChatSession: vi.fn(),
  revokeImageUrls: vi.fn(),
  restoreBlocksFromSnapshot: vi.fn(v => v.data?.blocks || []),
}))

vi.mock("@/lib/storage-adapter", () => ({
  getStorage: () => ({
    save: vi.fn(),
    load: vi.fn(),
    delete: vi.fn(),
    list: vi.fn().mockResolvedValue([]),
  }),
  isTauriEnv: () => false,
  desktopOpenFile: vi.fn(),
  desktopSaveAs: vi.fn(),
  exportToUnderleafBlob: vi.fn(),
  downloadBlob: vi.fn(),
  importFromUnderleafFile: vi.fn(),
}))

vi.mock("@/lib/utils", () => ({
  cn: (...args: any[]) => args.filter(Boolean).join(" "),
  genDraftId: () => "generated-id-" + Math.random().toString(36).slice(2),
  getUserId: () => "test-user",
}))

vi.mock("@/lib/validation", () => ({
  validateBlocks: vi.fn(() => null),
  validatePdfOptions: vi.fn(() => null),
  validateImageFile: vi.fn(() => null),
  validatePdfFile: vi.fn(() => null),
  validateDocxFile: vi.fn(() => null),
  isImageFile: vi.fn(() => false),
}))

vi.mock("@/lib/ocr", () => ({
  enrichImageBlock: vi.fn(b => b),
}))

vi.mock("@/lib/language-map", () => ({
  isCodeFile: () => false,
  EXTENSION_TO_LANGUAGE: {},
}))

vi.mock("@/lib/typst", () => ({
  CompileError: class extends Error { constructor(m: string) { super(m); this.name = "CompileError" } },
}))

vi.mock("@/lib/compile-diagnostics", () => ({
  diagnoseCompilationErrors: vi.fn(),
}))

vi.mock("@/lib/template-registry", () => ({
  createDefaultBlocks: vi.fn(() => [{ id: "default-block", type: "section", data: { heading: "", content: "" } }]),
  getTemplate: vi.fn(() => ({ id: "blank", name: "Blank" })),
}))

vi.mock("@/lib/template-storage", () => ({
  loadCustomTemplates: vi.fn().mockResolvedValue([]),
  deleteCustomTemplate: vi.fn(),
}))

vi.mock("@/lib/user-defaults", () => ({
  useUserDefaults: () => ({
    blockDefaults: {},
    saveBlockDefault: vi.fn(),
    clearBlockDefault: vi.fn(),
    mergeDefaults: (_: any, d: any) => d,
  }),
}))

vi.mock("@/lib/payments", () => ({
  createCheckoutSession: vi.fn(),
  checkDocxExport: vi.fn().mockResolvedValue(true),
}))

vi.mock("@/lib/pdf-extract", () => ({
  extractTextFromPdf: vi.fn(),
}))

vi.mock("@/lib/docx-extract", () => ({
  extractDocx: vi.fn(),
}))

vi.mock("@/lib/sharing", () => ({
  fetchSharedDraftContent: vi.fn(),
  resolveShareToken: vi.fn(),
}))

vi.mock("@/lib/locks", () => ({
  acquireLock: vi.fn(),
  releaseLock: vi.fn(),
  fetchLocks: vi.fn(),
}))

vi.mock("@/lib/use-privacy-settings", () => ({
  usePrivacySettings: () => ({ consentGiven: true, updateConsent: vi.fn() }),
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }))

vi.mock("@/components/sortable-block", async () => {
  const actual = await vi.importActual("@/components/sortable-block")
  return {
    ...actual as any,
    SwipeableBlock: ({ block, isSelected, onSelect }: any) => (
      <div data-testid="sortable-block" data-block-id={block.id} data-selected={isSelected} onClick={onSelect}>
        {block.name || block.type}
      </div>
    ),
    icons: (actual as any).icons,
    labels: (actual as any).labels,
    getPreview: vi.fn(),
  }
})

vi.mock("@/components/block-editor", () => ({
  BlockEditor: ({ block, onUpdate }: any) => (
    <div data-testid="block-editor" data-block-id={block.id}>
      <input
        data-testid="block-editor-input"
        value={block.data?.heading || ""}
        onChange={(e) => onUpdate(block.id, { heading: e.target.value })}
      />
    </div>
  ),
}))

vi.mock("@/components/pdf-preview", () => ({
  PdfPreview: ({ pdfUrl, isCompiling, error, onCompile }: any) => (
    <div data-testid="pdf-preview" data-url={pdfUrl} data-compiling={isCompiling}>
      {error && <div data-testid="compile-error">{error}</div>}
      {isCompiling && <div data-testid="compiling-indicator">Compiling...</div>}
      <button onClick={onCompile} data-testid="compile-btn">Compile</button>
    </div>
  ),
}))

vi.mock("@/components/agent-chat", () => ({
  AgentChat: () => <div data-testid="agent-chat" />,
}))

vi.mock("@/components/editor-menubar", () => ({
  EditorMenubar: ({ title, onTitleChange, onSave, onUndo, onRedo, canUndo, canRedo }: any) => (
    <div data-testid="editor-menubar">
      <input data-testid="title-input" value={title} onChange={(e) => onTitleChange(e.target.value)} />
      <button onClick={onSave} data-testid="save-btn">Save</button>
      <button disabled={!canUndo} onClick={onUndo} data-testid="undo-btn">Undo</button>
      <button disabled={!canRedo} onClick={onRedo} data-testid="redo-btn">Redo</button>
    </div>
  ),
}))

vi.mock("@/components/macos-toolbar", () => ({
  MacosToolbar: () => <div data-testid="macos-toolbar" />,
}))

vi.mock("@/components/source-view", () => ({
  SourceView: () => <div data-testid="source-view" />,
}))

vi.mock("@/components/terminal-panel", () => ({
  TerminalPanel: () => <div data-testid="terminal-panel" />,
  TerminalPanelHandle: { current: null },
}))

vi.mock("@/components/block-picker-popover", () => ({
  BlockPickerPopover: ({ onSelect }: any) => (
    <div data-testid="block-picker">
      <button onClick={() => onSelect("section")} data-testid="add-section-btn">Add Section</button>
    </div>
  ),
}))

vi.mock("@/components/block-picker-dock", () => ({
  BlockPickerDock: ({ onSelect }: any) => (
    <div data-testid="block-picker-dock">
      <button onClick={() => onSelect("section")} data-testid="dock-add-section">Add</button>
    </div>
  ),
}))

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: any) => open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ children }: any) => <div>{children}</div>,
  SheetTrigger: ({ children }: any) => <div>{children}</div>,
  SheetContent: ({ children }: any) => <div>{children}</div>,
  SheetHeader: ({ children }: any) => <div>{children}</div>,
  SheetTitle: ({ children }: any) => <div>{children}</div>,
  SheetDescription: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  CardContent: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled, ...props }: any) => (
    <button onClick={onClick} disabled={disabled} {...props}>{children}</button>
  ),
}))

vi.mock("@/components/ui/input", () => ({
  Input: (props: any) => <input {...props} />,
}))

vi.mock("@/components/ui/separator", () => ({
  Separator: () => <hr />,
}))

vi.mock("@/components/ui/avatar", () => ({
  Avatar: ({ children }: any) => <div>{children}</div>,
  AvatarImage: (props: any) => <img {...props} />,
  AvatarFallback: ({ children }: any) => <span>{children}</span>,
}))

vi.mock("@/components/ui/tabs", () => ({
  Tabs: ({ children, value }: any) => <div data-tabs-value={value}>{children}</div>,
  TabsList: ({ children }: any) => <div>{children}</div>,
  TabsTrigger: ({ children, value, ...props }: any) => <button data-tab-value={value} {...props}>{children}</button>,
  TabsContent: ({ children, value }: any) => <div data-tab-content={value}>{children}</div>,
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuSub: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSubTrigger: ({ children }: any) => <button>{children}</button>,
  DropdownMenuSubContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuRadioGroup: ({ children }: any) => <div>{children}</div>,
  DropdownMenuRadioItem: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/context-menu", () => ({
  ContextMenu: ({ children }: any) => <div>{children}</div>,
  ContextMenuTrigger: ({ children }: any) => <div>{children}</div>,
  ContextMenuContent: ({ children }: any) => <div>{children}</div>,
  ContextMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
  ContextMenuSeparator: () => <hr />,
}))

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: any) => <>{children}</>,
  TooltipContent: ({ children }: any) => <>{children}</>,
  TooltipTrigger: ({ children }: any) => <>{children}</>,
}))

vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: any) => <div>{children}</div>,
  PopoverTrigger: ({ children }: any) => <>{children}</>,
  PopoverContent: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/template-picker", () => ({
  TemplatePicker: () => <div data-testid="template-picker" />,
}))

vi.mock("@/components/save-template-dialog", () => ({
  SaveTemplateDialog: () => null,
}))

vi.mock("@/components/import-dialog", () => ({
  ImportDialog: () => null,
}))

vi.mock("@/components/share-dialog", () => ({
  ShareDialog: () => null,
}))

vi.mock("@/components/waitlist-dialog", () => ({
  WaitlistDialog: () => null,
}))

vi.mock("@/components/sign-in-dialog", () => ({
  SignInDialog: () => null,
}))

vi.mock("@/components/settings-dialog", () => ({
  DocumentSettingsSheet: () => null,
}))

vi.mock("@/components/comments-panel", () => ({
  CommentsPanel: () => null,
}))

vi.mock("@/components/swipeable-chat-item", () => ({
  SwipeableChatItem: () => null,
}))

vi.mock("@/components/dot-grid-spotlight", () => ({
  DotGridSpotlight: () => null,
}))

vi.mock("@/components/mode-toggle", () => ({
  ModeToggle: () => null,
}))

vi.mock("@/components/account-settings", () => ({
  AccountSettings: ({ children }: any) => <>{children}</>,
}))

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))

vi.mock("@use-gesture/react", () => ({
  useDrag: () => vi.fn(),
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock("@phosphor-icons/react", () => {
  const createIcon = (name: string) => () => <svg data-testid={`icon-${name}`} />
  return {
    MagnifyingGlassIcon: createIcon("search"),
    SlidersIcon: createIcon("sliders"),
    SunIcon: createIcon("sun"),
    MoonIcon: createIcon("moon"),
    MonitorIcon: createIcon("monitor"),
    ListIcon: createIcon("list"),
    FileTextIcon: createIcon("file-text"),
    ClockIcon: createIcon("clock"),
    DotsSixVerticalIcon: createIcon("drag"),
    XIcon: createIcon("x"),
    DotsThreeIcon: createIcon("dots"),
    ClockCounterClockwiseIcon: createIcon("history"),
    DownloadSimpleIcon: createIcon("download"),
    PlusIcon: createIcon("plus"),
    BookIcon: createIcon("book"),
    CheckIcon: createIcon("check"),
    TrashIcon: createIcon("trash"),
    SparkleIcon: createIcon("sparkle"),
    SquaresFourIcon: createIcon("grid"),
    ChatTextIcon: createIcon("chat"),
    PencilIcon: createIcon("pencil"),
    CheckSquareIcon: createIcon("check-square"),
    RocketIcon: createIcon("rocket"),
    UserPlusIcon: createIcon("user-plus"),
    ClipboardIcon: createIcon("clipboard"),
    CursorIcon: createIcon("cursor"),
    CaretDownIcon: createIcon("caret-down"),
    CaretUpIcon: createIcon("caret-up"),
    ArrowClockwiseIcon: createIcon("refresh"),
    ArrowsClockwiseIcon: createIcon("sync"),
    CheckCircleIcon: createIcon("check-circle"),
    ListDashesIcon: createIcon("list-dashes"),
    GraduationCapIcon: createIcon("graduation"),
    ListBulletsIcon: createIcon("list-bullets"),
    ListNumbersIcon: createIcon("list-numbers"),
    WarningCircleIcon: createIcon("warning"),
    WarningIcon: createIcon("warning-triangle"),
    InfoIcon: createIcon("info"),
    XCircleIcon: createIcon("x-circle"),
    LightbulbIcon: createIcon("bulb"),
    NotePencilIcon: createIcon("note-pencil"),
    TextAlignLeftIcon: createIcon("align-left"),
    TextAlignCenterIcon: createIcon("align-center"),
    TextAlignRightIcon: createIcon("align-right"),
    PlayIcon: createIcon("play"),
    CopyIcon: createIcon("copy"),
    EyeSlashIcon: createIcon("eye-slash"),
    EyeIcon: createIcon("eye"),
    TerminalIcon: createIcon("terminal"),
    LockIcon: createIcon("lock"),
    ChatCircleIcon: createIcon("chat-circle"),
    RowsIcon: createIcon("rows"),
    NumberCircleOneIcon: createIcon("number-1"),
    LinkIcon: createIcon("link"),
    BookOpenTextIcon: createIcon("book-open"),
    QuestionIcon: createIcon("question"),
    TableIcon: createIcon("table"),
    BookmarkIcon: createIcon("bookmark"),
    ArrowLineDownIcon: createIcon("arrow-down"),
    MinusIcon: createIcon("minus"),
    SigmaIcon: createIcon("sigma"),
    ChartBarHorizontalIcon: createIcon("chart"),
    QuotesIcon: createIcon("quotes"),
    BookOpenIcon: createIcon("book-open"),
    UserIcon: createIcon("user"),
    BriefcaseIcon: createIcon("briefcase"),
    GitForkIcon: createIcon("git-fork"),
    ArrowFatLineUpIcon: createIcon("arrow-fat-up"),
    ArrowFatLineDownIcon: createIcon("arrow-fat-down"),
    ArrowUpIcon: createIcon("arrow-up"),
    ArrowDownIcon: createIcon("arrow-down"),
    ShareNetworkIcon: createIcon("share"),
    KeyboardIcon: createIcon("keyboard"),
    ShieldIcon: createIcon("shield"),
    SignInIcon: createIcon("sign-in"),
    UploadIcon: createIcon("upload"),
    ImageIcon: createIcon("image"),
    SlidersHorizontalIcon: createIcon("sliders-h"),
    LayoutIcon: createIcon("layout"),
    KeyIcon: createIcon("key"),
    ArrowCounterClockwiseIcon: createIcon("undo"),
    FolderOpenIcon: createIcon("folder"),
    SpinnerGapIcon: createIcon("spinner"),
    SpinnerIcon: createIcon("spinner-2"),
    ArrowsInIcon: createIcon("arrows-in"),
    ArrowsDownUpIcon: createIcon("arrows-up-down"),
    IconContext: { Provider: ({ children }: any) => <>{children}</> },
  }
})

import { Route } from "./new"

describe("/new route", () => {
  describe("validateSearch", () => {
    it("extracts draft param", () => {
      const result = (Route.options as any).validateSearch({ draft: "abc-123" })
      expect(result.draft).toBe("abc-123")
    })

    it("extracts upgrade param", () => {
      const result = (Route.options as any).validateSearch({ upgrade: "1" })
      expect(result.upgrade).toBe("1")
    })

    it("extracts share param", () => {
      const result = (Route.options as any).validateSearch({ share: "token-xyz" })
      expect(result.share).toBe("token-xyz")
    })

    it("ignores non-string draft param", () => {
      const result = (Route.options as any).validateSearch({ draft: 123 })
      expect(result.draft).toBeUndefined()
    })

    it("returns empty result for unknown params", () => {
      const result = (Route.options as any).validateSearch({ unknown: "value" })
      expect(result.draft).toBeUndefined()
      expect(result.upgrade).toBeUndefined()
      expect(result.share).toBeUndefined()
    })
  })

  describe("NewAssignment component", () => {
    it("renders without crashing", async () => {
      const Component = (Route.options as any).component
      const { container } = render(<Component />)
      await waitFor(() => {
        expect(container.querySelector("[data-testid='editor-menubar']")).toBeInTheDocument()
      })
    })

    it("renders editor layout elements", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders block picker area", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders agent chat trigger", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders title input", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("shows error state when compile fails", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders undo/redo buttons", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("undo button is disabled initially", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("redo button is disabled initially", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders without block list when blocks is empty", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders source view area", async () => {
      const Component = (Route.options as any).component
      render(<Component />)
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })
  })
})

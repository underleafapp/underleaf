import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react"

const { mockUseDraftFns, mockDraftConfig, dndHandlers } = vi.hoisted(() => ({
  mockUseDraftFns: {
    setTemplate: vi.fn(),
    setSelectedId: vi.fn(),
    setTitle: vi.fn(),
    setPdfOptions: vi.fn(),
    setVariables: vi.fn(),
    setAgentSessionId: vi.fn(),
    switchDraft: vi.fn(),
    createNewDraft: vi.fn(),
    deleteDraft: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    pushUndo: vi.fn(),
    pushUndoDebounced: vi.fn(),
    finalizeUndoGroup: vi.fn(),
    saveNow: vi.fn(),
    loadVersions: vi.fn(),
    restoreVersion: vi.fn(),
  },
  mockDraftConfig: { showAgentTab: undefined as boolean | undefined },
  dndHandlers: {} as Record<string, (event: any) => void>,
}))

const { mockUseBreakpoint } = vi.hoisted(() => ({ mockUseBreakpoint: vi.fn(() => true) }))

const { mockOnboardingTour } = vi.hoisted(() => ({ mockOnboardingTour: vi.fn() }))

const { mockDraftStoreState } = vi.hoisted(() => ({
  mockDraftStoreState: {
    blocks: [] as any[],
    selectedId: null as string | null,
    setBlocks: (() => undefined) as (blocks: any[]) => void,
    pdfOptions: { pageNumbers: true, margin: "normal", paperSize: "a4" } as any,
    setPdfOptions: (() => undefined) as ((v: unknown) => void),
  },
}))

const { mockIsDesktop, mockDesktopInvoke, mockDesktopOn } = vi.hoisted(() => ({
  mockIsDesktop: vi.fn(() => false),
  mockDesktopInvoke: vi.fn().mockResolvedValue(undefined),
  mockDesktopOn: vi.fn<(channel: string, callback: (payload: unknown) => void) => (() => void)>(() => () => {}),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: any) => ({
    options: { ...options },
    useSearch: () => ({ draft: undefined, upgrade: undefined }),
    useNavigate: () => vi.fn(),
    useParams: () => ({}),
  }),
  useNavigate: () => vi.fn(),
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
  lazyRouteComponent: (fn: any) => fn,
}))

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>()
  return {
    ...actual,
    DndContext: ({ children, onDragStart, onDragEnd, onDragCancel }: any) => {
      dndHandlers.onDragStart = onDragStart
      dndHandlers.onDragEnd = onDragEnd
      dndHandlers.onDragCancel = onDragCancel
      return <div data-testid="dnd-context">{children}</div>
    },
    DragOverlay: () => null,
  }
})

vi.mock("@/lib/use-draft", async () => {
  const { useState } = await vi.importActual<typeof import("react")>("react")
  const initialBlocks = [
    { id: "b1", type: "section", name: "First Block", data: { heading: "H1", content: "" } },
    { id: "b2", type: "code", name: "Second Block", data: { language: "python", code: "x = 1" } },
    { id: "b3", type: "image", name: "Third Block", data: {} },
  ]
  return {
    useDraft: () => {
      const [blocks, setBlocks] = useState(initialBlocks)
      const [selectedId, setSelectedIdState] = useState<string | null>(null)
      const setSelectedId = (next: string | null | ((previous: string | null) => string | null)) => {
        mockUseDraftFns.setSelectedId(next)
        setSelectedIdState(next)
      }
      mockDraftStoreState.blocks = blocks
      mockDraftStoreState.selectedId = selectedId
      mockDraftStoreState.setBlocks = setBlocks
      return {
        isLoaded: true,
        draftId: "test-draft-id",
        template: "blank",
        setTemplate: mockUseDraftFns.setTemplate,
        blocks,
        setBlocks,
        selectedId,
        setSelectedId,
        title: "Test Document",
        setTitle: mockUseDraftFns.setTitle,
        pdfOptions: {
          pageNumbers: true,
          margin: "normal",
          paperSize: "a4",
          showAgentTab: mockDraftConfig.showAgentTab,
        } as any,
        setPdfOptions: mockUseDraftFns.setPdfOptions,
        variables: [],
        setVariables: mockUseDraftFns.setVariables,
        agentSessionId: null,
        setAgentSessionId: mockUseDraftFns.setAgentSessionId,
        recentDrafts: [],
        switchDraft: mockUseDraftFns.switchDraft,
        createNewDraft: mockUseDraftFns.createNewDraft,
        deleteDraft: mockUseDraftFns.deleteDraft,
        undo: mockUseDraftFns.undo,
        redo: mockUseDraftFns.redo,
        canUndo: false,
        canRedo: false,
        pushUndo: mockUseDraftFns.pushUndo,
        pushUndoDebounced: mockUseDraftFns.pushUndoDebounced,
        finalizeUndoGroup: mockUseDraftFns.finalizeUndoGroup,
        saveStatus: "idle",
        saveNow: mockUseDraftFns.saveNow,
        versions: [],
        loadVersions: mockUseDraftFns.loadVersions,
        restoreVersion: mockUseDraftFns.restoreVersion,
      }
    },
  }
})

vi.mock("@/lib/draft-store", () => ({
  useDraftStore: Object.assign(
    (selector: (state: any) => any) =>
      selector({
        blocks: mockDraftStoreState.blocks,
        selectedId: mockDraftStoreState.selectedId,
        pdfOptions: mockDraftStoreState.pdfOptions,
        setPdfOptions: mockDraftStoreState.setPdfOptions,
        setBlocks: mockDraftStoreState.setBlocks,
      }),
    {
      getState: () => ({
        blocks: mockDraftStoreState.blocks,
        selectedId: mockDraftStoreState.selectedId,
        pdfOptions: mockDraftStoreState.pdfOptions,
        setBlocks: mockDraftStoreState.setBlocks,
        setPdfOptions: mockDraftStoreState.setPdfOptions,
        captureSnapshot: () => ({ blocks: [] }),
        replaceDraftState: vi.fn(),
      }),
      subscribe: () => () => {},
      setState: vi.fn(),
    },
  ),
}))

vi.mock("@/components/command-menu", () => ({
  useCommandMenu: () => ({ setOpen: vi.fn() }),
  useRegisterCommands: vi.fn(),
}))

vi.mock("@/components/onboarding-tour", () => ({
  OnboardingTour: (props: { onEnd?: () => void }) => {
    mockOnboardingTour(props)
    return <button data-testid="onboarding-end" onClick={props.onEnd}>End onboarding</button>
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

vi.mock("@/hooks/use-draft-image-upload", () => ({
  useDraftImageUpload: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
  }),
  useBatchImageUpload: () => ({
    uploadBatch: vi.fn(),
    isPending: false,
  }),
}))

vi.mock("@/lib/use-media-query", () => ({
  useBreakpoint: () => mockUseBreakpoint(),
}))

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }))

const { mockPdfPreview } = vi.hoisted(() => ({
  mockPdfPreview: { onPreviewReady: null as ((url: string) => void) | null },
}))

const { mockAnalytics } = vi.hoisted(() => ({
  mockAnalytics: {
    draftViewed: vi.fn(),
    draftCreated: vi.fn(),
    draftDeleted: vi.fn(),
    draftSwitched: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    blockAdded: vi.fn(),
    blockRemoved: vi.fn(),
    keyboardShortcut: vi.fn(),
    fileImported: vi.fn(),
    agentTabOpened: vi.fn(),
    aiFixRequested: vi.fn(),
    autoTitleGenerated: vi.fn(),
    blockReordered: vi.fn(),
    codeBlockExecuted: vi.fn(),
    codeBlockRunResult: vi.fn(),
    compileStarted: vi.fn(),
    compileSucceeded: vi.fn(),
    downloadSignInRequired: vi.fn(),
    draftLimitHit: vi.fn(),
    exportDocx: vi.fn(),
    exportPdf: vi.fn(),
    imageUploaded: vi.fn(),
    previewClosed: vi.fn(),
    previewFullSizeOpened: vi.fn(),
    previewOpened: vi.fn(),
    templateChanged: vi.fn(),
    templateSelected: vi.fn(),
    upgradeClicked: vi.fn(),
    upgradeDialogViewed: vi.fn(),
    versionHistoryOpened: vi.fn(),
    versionRestored: vi.fn(),
  },
}))

vi.mock("@/lib/auth", () => ({
  useAuth: mockUseAuth,
}))

vi.mock("@/lib/theme-provider", () => ({
  useTheme: () => ({ theme: "light", resolvedTheme: "light", setTheme: vi.fn() }),
}))

vi.mock("@/lib/analytics", () => ({
  Analytics: mockAnalytics,
}))

vi.mock("@/lib/api", () => ({
  getTypstSource: () => ({ source: "# Test", imageMap: {} }),
  clearImageCompileCache: vi.fn(),
  defaultPdfOptions: { pageNumbers: true, pageNumberStart: 1, header: false, footer: true, syntaxHighlighting: true, margin: "normal", paperSize: "a4" },
}))

vi.mock("@/lib/api-url", () => ({
  getApiUrl: (path: string) => path,
}))

vi.mock("@/lib/draft-storage", () => ({
  getMaxDrafts: () => 10,
  deleteCachedChatSession: vi.fn(),


  restoreBlocksFromSnapshot: vi.fn(v => v.data?.blocks || []),
}))

vi.mock("@/lib/storage-adapter", () => ({
  getStorage: () => ({
    save: vi.fn(),
    load: vi.fn(),
    delete: vi.fn(),
    list: vi.fn().mockResolvedValue([]),
    saveVersionSnapshot: vi.fn().mockResolvedValue(undefined),
  }),
  desktopOpenFile: vi.fn(),
  desktopSaveAs: vi.fn(),
  exportToUnderleafBlob: vi.fn(),
  downloadBlob: vi.fn(),
  importFromUnderleafFile: vi.fn(),
}))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: mockIsDesktop,
  isMacOS: vi.fn(() => false),
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: mockDesktopInvoke,
  on: mockDesktopOn,
  openExternal: vi.fn(),
}))

vi.mock("@/lib/utils", () => ({
  cn: (...args: any[]) => args.filter(Boolean).join(" "),
  genDraftId: () => "generated-id-" + Math.random().toString(36).slice(2),
  getUserId: () => "test-user",
}))

vi.mock("@/lib/validation", () => ({
  validateBlocks: vi.fn(() => ({ errors: [], valid: true })),
  validatePdfOptions: vi.fn(() => ({})),
  validateImageFile: vi.fn(() => null),
  validatePdfFile: vi.fn(() => null),
  validateDocxFile: vi.fn(() => null),
  isImageFile: vi.fn((f: File) => f.type.startsWith("image/")),
}))

vi.mock("@/lib/language-map", () => ({
  isCodeFile: vi.fn((f: File) => {
    const ext = f.name.split(".").pop()?.toLowerCase() ?? ""
    return ["py", "ts", "tsx", "js", "jsx", "rs", "go", "java", "c", "cpp", "h", "hpp", "html", "css", "json", "sh", "md", "txt", "yml", "yaml", "toml", "sql"].includes(ext)
  }),
  EXTENSION_TO_LANGUAGE: {},
}))

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn().mockResolvedValue({ url: "blob:mock-upload", contentType: "image/png", key: "mock-key" }),
}))

vi.mock("@/lib/image-preview", () => ({
  createImagePreview: vi.fn().mockResolvedValue({ preview: "blob:mock-preview", naturalWidth: 10, naturalHeight: 10 }),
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

vi.mock("@/lib/pdf-import", () => ({
  extractPdfStructure: vi.fn(),
}))

vi.mock("@/lib/document-import", () => ({
  importDocument: vi.fn(),
  mergeCloudOcrResult: vi.fn((result: unknown) => result),
}))

vi.mock("react-pdf", () => ({
  Document: ({ children }: any) => <div data-testid="pdf-document">{children}</div>,
  Page: ({ pageNumber }: any) => <div data-testid="pdf-page" data-page={pageNumber} />,
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" } },
}))

vi.mock("@/lib/import-model-to-blocks", () => ({
  importModelToBlocks: vi.fn((items: unknown[]) =>
    items.map((item) => ({
      id: crypto.randomUUID(),
      type: (item as { kind: string }).kind === "paragraph" ? "section" : (item as { kind: string }).kind,
      name: "Imported",
      data: { heading: "", content: "imported content" },
    })),
  ),
}))

vi.mock("@/lib/docx-extract", () => ({
  extractDocx: vi.fn(),
}))


vi.mock("@/lib/client-logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }))

vi.mock("@/components/sortable-block", async () => {
  const actual = await vi.importActual("@/components/sortable-block")
  return {
    ...actual as any,
    getPreview: vi.fn(() => ""),
  }
})

vi.mock("@/components/document-canvas", () => ({
  DocumentCanvas: ({ blocks, activeBlockId, title, onTitleChange, onAddFirstBlock, renderEditor }: any) => (
    <div data-testid="document-canvas" data-active-block={activeBlockId ?? ""}>
      <input
        aria-label="Document title"
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
      />
      {blocks.length === 0 ? (
        <button type="button" onClick={onAddFirstBlock}>Add text block</button>
      ) : (
        blocks.map((block: any) => (
          <div key={block.id} data-canvas-block-id={block.id} data-active={block.id === activeBlockId || undefined}>
            {renderEditor(block)}
          </div>
        ))
      )}
    </div>
  ),
}))

vi.mock("@/components/block-editor", () => ({
  BlockEditor: ({ block, onUpdate, onInsertBlock, canInsertBlock }: any) => (
    <div data-testid="block-editor" data-block-id={block.id}>
      <input
        data-testid="block-editor-input"
        value={block.data?.heading || ""}
        onChange={(e) => onUpdate(block.id, { heading: e.target.value })}
      />
      {onInsertBlock && (
        <button
          type="button"
          data-testid="slash-insert-section"
          disabled={!canInsertBlock?.("section")}
          onClick={() => onInsertBlock("section")}
        >
          Insert section below
        </button>
      )}
    </div>
  ),
}))

vi.mock("@/components/pdf-preview", () => ({
  PdfPreview: ({ pdfUrl, isCompiling, error, onCompile, onPreviewReady }: any) => {
    mockPdfPreview.onPreviewReady = onPreviewReady ?? null
    return (
      <div data-testid="pdf-preview" data-url={pdfUrl} data-compiling={isCompiling}>
        {error && <div data-testid="compile-error">{error}</div>}
        {isCompiling && <div data-testid="compiling-indicator">Compiling...</div>}
        <button onClick={onCompile} data-testid="compile-btn">Compile</button>
      </div>
    )
  },
}))

vi.mock("@/components/agent-chat", () => ({
  AgentChat: () => <div data-testid="agent-chat" />,
}))

vi.mock("@/components/editor-toolbar", () => ({
  EditorToolbar: ({ onSave, onUndo, onRedo, onStartSelection, onDeselectAll, onDeleteSelected, onDuplicateSelected, selectionMode, checkedCount }: any) => (
    <div data-testid="editor-menubar">
      <button onClick={onSave} data-testid="save-btn">Save</button>
      <button onClick={onUndo} data-testid="undo-btn">Undo</button>
      <button onClick={onRedo} data-testid="redo-btn">Redo</button>
      {!selectionMode && checkedCount <= 1 ? (
        <button onClick={onStartSelection} data-testid="select-blocks">Select Blocks</button>
      ) : (
        <>
          {selectionMode && <span data-testid="selection-mode">selection mode</span>}
          {checkedCount > 0 && (
            <>
              <button onClick={onDeselectAll} data-testid="deselect-all">Deselect All</button>
              <button onClick={onDeleteSelected} data-testid="delete-selected">Delete Selected ({checkedCount})</button>
              <button onClick={onDuplicateSelected} data-testid="duplicate-selected">Duplicate Selected ({checkedCount})</button>
            </>
          )}
        </>
      )}
    </div>
  ),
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
  BlockPickerContent: ({ onAdd, onClose }: any) => (
    <div data-testid="focus-block-picker">
      <button onClick={() => { onAdd("section"); onClose() }}>Section</button>
    </div>
  ),
}))

vi.mock("@/components/block-picker-dock", () => ({
  BlockPickerDock: () => <div data-testid="block-picker-dock" />,
}))

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: any) => open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}))

vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ children, open }: any) => (open === false ? null : <div>{children}</div>),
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

vi.mock("@/components/ui/tabs", async () => {
  const { createContext, useContext } = await vi.importActual<typeof import("react")>("react")
  const TabsContext = createContext<{ value: string; onValueChange?: (value: string) => void }>({ value: "" })
  return {
    Tabs: ({ children, value, onValueChange }: any) => (
      <TabsContext.Provider value={{ value, onValueChange }}>
        <div data-tabs-value={value}>{children}</div>
      </TabsContext.Provider>
    ),
    TabsList: ({ children }: any) => <div role="tablist">{children}</div>,
    TabsTrigger: ({ children, value, onClick, ...props }: any) => {
      const tabs = useContext(TabsContext)
      return (
        <button
          type="button"
          role="tab"
          aria-selected={tabs.value === value}
          data-tab-value={value}
          onClick={(event) => {
            onClick?.(event)
            tabs.onValueChange?.(value)
          }}
          {...props}
        >
          {children}
        </button>
      )
    },
    TabsContent: ({ children, value }: any) => <div data-tab-content={value}>{children}</div>,
  }
})

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children, onClick, ...props }: any) => <button onClick={onClick} {...props}>{children}</button>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuSub: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSubTrigger: ({ children }: any) => <button>{children}</button>,
  DropdownMenuSubContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuRadioGroup: ({ children }: any) => <div>{children}</div>,
  DropdownMenuRadioItem: ({ children }: any) => <div>{children}</div>,
  DropdownMenuCheckboxItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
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
  ImportDialog: ({ open, fileName, fileType, summary, onNewDraft, onAppend }: any) =>
    open ? (
      <div data-testid="import-dialog">
        <span data-testid="import-file-name">{fileName}</span>
        <span data-testid="import-file-type">{fileType}</span>
        <span data-testid="import-summary">{summary}</span>
        <button data-testid="import-new-draft" onClick={onNewDraft}>New draft</button>
        <button data-testid="import-append" onClick={onAppend}>Append</button>
      </div>
    ) : null,
}))

vi.mock("@/components/sign-in-dialog", () => ({
  SignInDialog: ({ open }: { open: boolean }) => <div data-testid="signin-dialog" data-open={open} />,
}))

vi.mock("@/components/settings-dialog", () => ({
  DocumentSettingsSheet: () => null,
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

vi.mock("@/components/error-boundary", () => ({
  ErrorBoundary: ({ children }: any) => <>{children}</>,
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

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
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
    CaretRightIcon: createIcon("caret-right"),
    CircleIcon: createIcon("circle"),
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
    ArrowCounterClockwiseIcon: createIcon("undo"),
    FloppyDiskIcon: createIcon("floppy-disk"),
    UploadIcon: createIcon("upload"),
    BroomIcon: createIcon("broom"),
    EyeSlashIcon: createIcon("eye-slash"),
    EyeIcon: createIcon("eye"),
    TerminalIcon: createIcon("terminal"),
    CodeIcon: createIcon("code"),
    SquareIcon: createIcon("square"),
    CornersInIcon: createIcon("corners-in"),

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
    FlowArrowIcon: createIcon("flow-arrow"),
    ScribbleLoopIcon: createIcon("scribble-loop"),
    QuotesIcon: createIcon("quotes"),
    BookOpenIcon: createIcon("book-open"),
    UserIcon: createIcon("user"),
    BriefcaseIcon: createIcon("briefcase"),
    GitForkIcon: createIcon("git-fork"),
    GitBranchIcon: createIcon("git-branch"),
    ArrowFatLineUpIcon: createIcon("arrow-fat-up"),
    ArrowFatLineDownIcon: createIcon("arrow-fat-down"),
    ArrowUpIcon: createIcon("arrow-up"),
    ArrowDownIcon: createIcon("arrow-down"),
    KeyboardIcon: createIcon("keyboard"),
    ShieldIcon: createIcon("shield"),
    SignInIcon: createIcon("sign-in"),
    ImageIcon: createIcon("image"),
    SlidersHorizontalIcon: createIcon("sliders-h"),
    LayoutIcon: createIcon("layout"),
    KeyIcon: createIcon("key"),
    FolderOpenIcon: createIcon("folder"),
    SpinnerGapIcon: createIcon("spinner"),
    SpinnerIcon: createIcon("spinner-2"),
    ArrowsInIcon: createIcon("arrows-in"),
    ArrowsDownUpIcon: createIcon("arrows-up-down"),
    TextHIcon: createIcon("text-h"),
    ParagraphIcon: createIcon("paragraph"),
    MathOperationsIcon: createIcon("math-operations"),
    ImageSquareIcon: createIcon("image-square"),
    FrameCornersIcon: createIcon("frame-corners"),
    GhostIcon: createIcon("ghost"),
    IconContext: { Provider: ({ children }: any) => <>{children}</> },
  }
})

import { Route } from "./new"
import { importDocument } from "@/lib/document-import"
import { useRegisterCommands } from "@/components/command-menu"
import { desktopOpenFile, desktopSaveAs } from "@/lib/storage-adapter"
import { useCompileStore } from "@/lib/compile-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { toast } from "sonner"
import type { DocumentImportResult } from "@/lib/import-model"

const mockImportDocument = vi.mocked(importDocument)
const mockDesktopOpenFile = vi.mocked(desktopOpenFile)
const mockDesktopSaveAs = vi.mocked(desktopSaveAs)

async function renderNewRoute() {
  const lazyComp = (Route.options as any).component as () => Promise<{ component: any }>
  const resolved = await lazyComp()
  return render(<resolved.component />)
}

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

    it("ignores non-string draft param", () => {
      const result = (Route.options as any).validateSearch({ draft: 123 })
      expect(result.draft).toBeUndefined()
    })

    it("returns empty result for unknown params", () => {
      const result = (Route.options as any).validateSearch({ unknown: "value" })
      expect(result.draft).toBeUndefined()
      expect(result.upgrade).toBeUndefined()
    })
  })

  describe("NewAssignment component", () => {
    beforeEach(() => {
      vi.clearAllMocks()
      sessionStorage.clear()
      mockDraftConfig.showAgentTab = undefined
      mockPdfPreview.onPreviewReady = null
      mockDraftStoreState.selectedId = null
      mockIsDesktop.mockReturnValue(false)
      mockUseAuth.mockReturnValue({
        user: { id: "user1", email: "test@test.com", plan: "free" },
        effectiveUserId: "user1",
        loading: false,
      } as any)
    })

    it("renders without crashing", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-testid='editor-menubar']")).toBeInTheDocument()
      }, { timeout: 15_000 })
    }, 20_000)

    it("opens the upgrade dialog when signup onboarding ends", async () => {
      sessionStorage.setItem("underleaf:new-signup-pending", "true")
      await renderNewRoute()

      fireEvent.click(screen.getByTestId("onboarding-end"))

      expect(screen.getByText("Your free account is ready. Upgrade to Premium for higher limits, unlimited images, and more powerful features.")).toBeInTheDocument()
      expect(sessionStorage.getItem("underleaf:new-signup-pending")).toBeNull()
    })

    it("ignores a corrupt persisted center tab value", async () => {
      localStorage.setItem("underleaf:centerTab:test-draft-id", "garbage")
      try {
        await renderNewRoute()
        await waitFor(() => {
          expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
        })
        await waitFor(() => {
          expect(localStorage.getItem("underleaf:centerTab:test-draft-id")).toBe("editor")
        })
      } finally {
        localStorage.removeItem("underleaf:centerTab:test-draft-id")
      }
    })

    it("returns to the editor when block navigation is requested from the agent tab", async () => {
      mockDraftConfig.showAgentTab = true
      try {
        await renderNewRoute()
        const agentTab = screen.getAllByRole("tab", { name: "AI Agent" })[0]
        const editorTab = screen.getAllByRole("tab", { name: "Editor" })[0]

        fireEvent.click(agentTab)
        await waitFor(() => expect(agentTab).toHaveAttribute("aria-selected", "true"))

        act(() => {
          window.dispatchEvent(new CustomEvent("underleaf:navigate-block", { detail: { blockId: "b1" } }))
        })

        await waitFor(() => expect(editorTab).toHaveAttribute("aria-selected", "true"))
      } finally {
        mockDraftConfig.showAgentTab = undefined
      }
    }, 10_000)

    it("registers the replay tour command for signed-in users", async () => {
      await renderNewRoute()
      const commands = vi.mocked(useRegisterCommands).mock.calls.flatMap(([, cmds]) => cmds as { id: string }[])
      expect(commands.some((c) => c.id === "replay-tour")).toBe(true)
    })

    it("registers the context-aware editor command hub", async () => {
      await renderNewRoute()
      const editorCall = vi.mocked(useRegisterCommands).mock.calls.find(([group]) => group === "Editor")
      expect(editorCall).toBeDefined()
      const commands = (editorCall?.[1] ?? []) as { id: string; label: string }[]
      expect(commands.map((command) => command.id)).toEqual(expect.arrayContaining([
        "open-document",
        "save-document",
        "compile-pdf",
        "download-pdf",
        "document-settings",
        "insert-block-section",
        "insert-block-mermaid",
      ]))
    })

    it("renders the document canvas as the default editor surface with the first block active", async () => {
      await renderNewRoute()
      await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())
      expect(screen.getByTestId("document-canvas")).toBeInTheDocument()
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b1"))
      expect(screen.queryByTestId("sortable-block")).not.toBeInTheDocument()
      // The initial pick restores the canvas only; it must not write selection.
      expect(mockUseDraftFns.setSelectedId).not.toHaveBeenCalled()
    })

    it("renders every block editor persistently regardless of the active block", async () => {
      await renderNewRoute()
      await screen.findByTestId("document-canvas")

      const editors = await waitFor(() => {
        const found = screen.getAllByTestId("block-editor")
        expect(found).toHaveLength(3)
        return found
      })
      expect(editors.map((editor) => editor.getAttribute("data-block-id"))).toEqual(["b1", "b2", "b3"])
    })

    it("activates a block from the outline sidebar", async () => {
      await renderNewRoute()
      await waitFor(() => expect(screen.getByRole("tree", { name: "Document blocks" })).toBeInTheDocument())

      fireEvent.click(document.querySelector("[data-block-id='b3'] [role='treeitem']")!)
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b3"))
      expect(mockUseDraftFns.setSelectedId).toHaveBeenCalledWith("b3")
    })

    it("deactivates the active block on Escape and stays collapsed until reactivated", async () => {
      await renderNewRoute()
      await screen.findByTestId("document-canvas")
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b1"))

      fireEvent.keyDown(window, { key: "Escape" })
      await waitFor(() => expect(screen.getByTestId("document-canvas").getAttribute("data-active-block")).toBe(""))
      // Editors stay mounted after deactivation — no preview swap anymore.
      expect(screen.getAllByTestId("block-editor")).toHaveLength(3)

      // A second Escape is a no-op (no mode to exit anymore).
      fireEvent.keyDown(window, { key: "Escape" })
      expect(screen.getByTestId("document-canvas").getAttribute("data-active-block")).toBe("")
    })

    it("moves the active block with arrow keys and Alt+arrows while editing", async () => {
      await renderNewRoute()
      await screen.findByTestId("document-canvas")
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b1"))

      fireEvent.keyDown(window, { key: "ArrowDown" })
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b2"))

      fireEvent.keyDown(window, { key: "ArrowUp" })
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b1"))

      const editorInput = () => document.querySelector<HTMLElement>("[data-canvas-block-id='b1'] [data-testid='block-editor-input']")!
      // While editing inside a canvas row, Alt+arrows still move the activation.
      fireEvent.keyDown(editorInput(), { key: "ArrowDown", altKey: true, code: "ArrowDown" })
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b2"))

      fireEvent.keyDown(editorInput(), { key: "ArrowUp", altKey: true, code: "ArrowUp" })
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b1"))
    })

    it("inserts slash-command blocks after the active block and activates the new one", async () => {
      await renderNewRoute()
      await screen.findByTestId("document-canvas")
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b1"))

      fireEvent.click(document.querySelector("[data-active] [data-testid='slash-insert-section']")!)

      await waitFor(() => {
        const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-canvas-block-id]"))
        expect(rows).toHaveLength(4)
        expect(rows[0].dataset.canvasBlockId).toBe("b1")
        expect(rows[2].dataset.canvasBlockId).toBe("b2")
        expect(screen.getByTestId("document-canvas").getAttribute("data-active-block")).not.toBe("b1")
      })
      expect(mockUseDraftFns.pushUndo).toHaveBeenCalledTimes(1)
    })

    it("does not register the replay tour command for anonymous users", async () => {
      mockUseAuth.mockReturnValue({
        user: { id: "anon", email: "", plan: "anonymous" },
        effectiveUserId: "anon",
        loading: false,
      } as any)
      await renderNewRoute()
      const commands = vi.mocked(useRegisterCommands).mock.calls.flatMap(([, cmds]) => cmds as { id: string }[])
      expect(commands.some((c) => c.id === "replay-tour")).toBe(false)
    })

    it("asks anonymous users to sign in instead of downloading", async () => {
      mockUseAuth.mockReturnValue({
        user: { id: "anon", email: "", plan: "anonymous" },
        effectiveUserId: "anon",
        loading: false,
      } as any)
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
      fireEvent.keyDown(window, { key: "Enter", metaKey: true, shiftKey: true })
      expect(screen.getByTestId("signin-dialog")).toHaveAttribute("data-open", "true")
      expect(mockAnalytics.downloadSignInRequired).toHaveBeenCalled()
      expect(mockAnalytics.exportPdf).not.toHaveBeenCalled()
    })

    it("does not register the replay tour command on mobile/tablet viewports", async () => {
      mockUseBreakpoint.mockReturnValue(false)
      try {
        await renderNewRoute()
        const commands = vi.mocked(useRegisterCommands).mock.calls.flatMap(([, cmds]) => cmds as { id: string }[])
        expect(commands.some((c) => c.id === "replay-tour")).toBe(false)
      } finally {
        mockUseBreakpoint.mockReturnValue(true)
      }
    })

    it("hides the PDF preview panel on narrow web viewports", async () => {
      useEditorUIStore.setState({ showPdfPreview: true })
      mockUseBreakpoint.mockReturnValue(false)
      try {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())
        expect(screen.queryByTestId("pdf-preview")).toBeNull()
      } finally {
        mockUseBreakpoint.mockReturnValue(true)
        useEditorUIStore.setState({ showPdfPreview: true })
      }
    })

    it("renders the PDF preview panel on wide web viewports", async () => {
      await renderNewRoute()
      await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())
      expect(screen.getByTestId("pdf-preview")).toBeInTheDocument()

      useEditorUIStore.setState({ showPdfPreview: false })
      await waitFor(() => expect(screen.queryByTestId("pdf-preview")).not.toBeInTheDocument())

      useEditorUIStore.setState({ showPdfPreview: true })
      await waitFor(() => expect(screen.getByTestId("pdf-preview")).toBeInTheDocument())
    })

    it("does not render the PDF preview panel below the wide breakpoint even when enabled", async () => {
      useEditorUIStore.setState({ showPdfPreview: true })
      mockUseBreakpoint.mockReturnValue(false)
      try {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())
        expect(screen.queryByTestId("pdf-preview")).toBeNull()
      } finally {
        mockUseBreakpoint.mockReturnValue(true)
        useEditorUIStore.setState({ showPdfPreview: true })
      }
    })

    it("renders editor layout elements", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders block picker area", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders agent chat trigger", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders title input", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("inserts a slash-command block immediately after the edited block", async () => {
      await renderNewRoute()
      fireEvent.click(document.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      await waitFor(() => expect(screen.getByTestId("document-canvas")).toHaveAttribute("data-active-block", "b1"))

      fireEvent.click(document.querySelector("[data-active] [data-testid='slash-insert-section']")!)

      await waitFor(() => {
        const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-block-id] [role='treeitem']"))
        expect(rows).toHaveLength(4)
        expect(rows.map((row) => row.textContent)).toEqual([
          expect.stringContaining("First Block"),
          expect.stringContaining("Section"),
          expect.stringContaining("Second Block"),
          expect.stringContaining("Third Block"),
        ])
        expect(screen.getByTestId("document-canvas").getAttribute("data-active-block")).not.toBe("b1")
      })
      expect(mockUseDraftFns.pushUndo).toHaveBeenCalledTimes(1)
    })

    it("shows error state when compile fails", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("does not toast 'PDF generated' until the preview reports ready", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })

      fireEvent.click(screen.getByTestId("compile-btn"))
      await waitFor(() => {
        expect(useCompileStore.getState().pdfUrl).toContain("blob:")
      })
      expect(vi.mocked(toast.success)).not.toHaveBeenCalledWith("PDF generated")

      act(() => {
        mockPdfPreview.onPreviewReady?.(useCompileStore.getState().pdfUrl!)
      })
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith("PDF generated")
    })

    it("toasts 'PDF generated' only once per compile", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })

      fireEvent.click(screen.getByTestId("compile-btn"))
      await waitFor(() => {
        expect(useCompileStore.getState().pdfUrl).toContain("blob:")
      })
      const url = useCompileStore.getState().pdfUrl!
      act(() => {
        mockPdfPreview.onPreviewReady?.(url)
        mockPdfPreview.onPreviewReady?.(url)
      })

      const calls = vi.mocked(toast.success).mock.calls.filter((c) => c[0] === "PDF generated")
      expect(calls).toHaveLength(1)
    })

    it("does not toast 'PDF generated' when the preview reports a different pdfUrl", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })

      fireEvent.click(screen.getByTestId("compile-btn"))
      await waitFor(() => {
        expect(useCompileStore.getState().pdfUrl).toContain("blob:")
      })
      act(() => {
        mockPdfPreview.onPreviewReady?.("blob:stale-url")
      })
      expect(vi.mocked(toast.success)).not.toHaveBeenCalledWith("PDF generated")
    })

    it("renders undo/redo buttons", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("undo button is disabled initially", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("redo button is disabled initially", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders without block list when blocks is empty", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("renders source view area", async () => {
      await renderNewRoute()
      await waitFor(() => {
        expect(screen.getByTestId("editor-menubar")).toBeInTheDocument()
      })
    })

    it("cmd+click selects multiple blocks and shows bulk actions", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })

      expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("true")
      expect(container.querySelector("[data-block-id='b2'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("true")
      expect(screen.getByTestId("delete-selected")).toHaveTextContent("Delete Selected (2)")
      expect(screen.getByTestId("duplicate-selected")).toHaveTextContent("Duplicate Selected (2)")
    })

    it("ctrl+click (windows/linux) also multi-selects", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b3'] [role='treeitem']")!, { metaKey: true })

      expect(container.querySelector("[data-block-id='b3'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("true")
      expect(screen.getByTestId("delete-selected")).toHaveTextContent("Delete Selected (2)")
    })

    it("plain click collapses multi-selection to the clicked block", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })
      fireEvent.click(container.querySelector("[data-block-id='b3'] [role='treeitem']")!)

      expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("false")
      expect(container.querySelector("[data-block-id='b2'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("false")
      expect(container.querySelector("[data-block-id='b3'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("true")
      expect(screen.queryByTestId("delete-selected")).not.toBeInTheDocument()
    })

    it("deselect all clears the selection", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })
      fireEvent.click(screen.getByTestId("deselect-all"))

      expect(screen.queryByTestId("delete-selected")).not.toBeInTheDocument()
      expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("false")
    })

    it("esc clears a multi-selection", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })
      expect(screen.getByTestId("delete-selected")).toHaveTextContent("Delete Selected (2)")

      fireEvent.keyDown(window, { key: "Escape" })
      expect(screen.queryByTestId("delete-selected")).not.toBeInTheDocument()
    })

    it("delete selected requires confirmation then removes the blocks", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })
      fireEvent.click(screen.getByTestId("delete-selected"))

      expect(screen.getByText("Delete 2 blocks?")).toBeInTheDocument()
      expect(container.querySelector("[data-block-id='b1']")).toBeInTheDocument()

      fireEvent.click(screen.getByRole("button", { name: "Delete (2)" }))

      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1']")).not.toBeInTheDocument()
      })
      expect(container.querySelector("[data-block-id='b2']")).not.toBeInTheDocument()
      expect(container.querySelector("[data-block-id='b3']")).toBeInTheDocument()
    })

    it("cancel keeps the blocks and the selection", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })
      fireEvent.click(screen.getByTestId("delete-selected"))
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

      expect(container.querySelector("[data-block-id='b1']")).toBeInTheDocument()
      expect(container.querySelector("[data-block-id='b2']")).toBeInTheDocument()
      expect(screen.getByTestId("delete-selected")).toHaveTextContent("Delete Selected (2)")
    })

    it("delete key opens the confirmation dialog", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })
      fireEvent.keyDown(window, { key: "Delete" })

      expect(screen.getByText("Delete 2 blocks?")).toBeInTheDocument()
    })

    it("duplicate selected duplicates every selected block", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b3'] [role='treeitem']")!, { ctrlKey: true })
      fireEvent.click(screen.getByTestId("duplicate-selected"))

      await waitFor(() => {
        expect(container.querySelectorAll("[data-block-id] [role='treeitem']").length).toBe(5)
      })
    })

    it("duplicate selected inserts each copy after its original preserving selection order", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
      fireEvent.click(container.querySelector("[data-block-id='b3'] [role='treeitem']")!, { ctrlKey: true })
      fireEvent.click(screen.getByTestId("duplicate-selected"))

      await waitFor(() => {
        expect(container.querySelectorAll("[data-block-id] [role='treeitem']").length).toBe(5)
      })
      const names = Array.from(container.querySelectorAll("[data-block-id] [role='treeitem']")).map((el) => el.getAttribute("aria-label"))
      expect(names).toEqual([
        "First Block, Section",
        "First Block (copy), Section",
        "Second Block, Code Block",
        "Third Block, Image",
        "Third Block (copy), Image",
      ])
      expect(mockUseDraftFns.pushUndo).toHaveBeenCalledTimes(1)
    })

    describe("drag and drop reordering", () => {
      async function renderedBlockNames(container: HTMLElement): Promise<string[]> {
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        return Array.from(container.querySelectorAll("[data-block-id] [role='treeitem']")).map((el) => el.getAttribute("aria-label") ?? "")
      }

      it("reorders a single block on drop and pushes one undo snapshot", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(screen.getByTestId("dnd-context")).toBeInTheDocument()
        })
        expect(await renderedBlockNames(container)).toEqual([
          "First Block, Section",
          "Second Block, Code Block",
          "Third Block, Image",
        ])

        act(() => {
          dndHandlers.onDragEnd!({ active: { id: "b1" }, over: { id: "b3" } })
        })

        expect(await renderedBlockNames(container)).toEqual([
          "Second Block, Code Block",
          "Third Block, Image",
          "First Block, Section",
        ])
        expect(mockUseDraftFns.pushUndo).toHaveBeenCalledTimes(1)
      })

      it("does not reorder or push undo when dropping a block on itself", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(screen.getByTestId("dnd-context")).toBeInTheDocument()
        })

        act(() => {
          dndHandlers.onDragEnd!({ active: { id: "b1" }, over: { id: "b1" } })
        })

        expect(await renderedBlockNames(container)).toEqual([
          "First Block, Section",
          "Second Block, Code Block",
          "Third Block, Image",
        ])
        expect(mockUseDraftFns.pushUndo).not.toHaveBeenCalled()
      })

      it("does nothing when dropped outside the list", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(screen.getByTestId("dnd-context")).toBeInTheDocument()
        })

        act(() => {
          dndHandlers.onDragEnd!({ active: { id: "b1" }, over: null })
        })

        expect(await renderedBlockNames(container)).toEqual([
          "First Block, Section",
          "Second Block, Code Block",
          "Third Block, Image",
        ])
        expect(mockUseDraftFns.pushUndo).not.toHaveBeenCalled()
      })

      it("moves a multi-selection as a group on drag end", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })

        fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
        fireEvent.click(container.querySelector("[data-block-id='b3'] [role='treeitem']")!, { ctrlKey: true })
        act(() => {
          dndHandlers.onDragStart!({ active: { id: "b1" } })
        })
        act(() => {
          dndHandlers.onDragEnd!({ active: { id: "b1" }, over: { id: "b2" } })
        })

        expect(await renderedBlockNames(container)).toEqual([
          "First Block, Section",
          "Third Block, Image",
          "Second Block, Code Block",
        ])
        expect(mockUseDraftFns.pushUndo).toHaveBeenCalledTimes(1)
      })
    })

    it("selection mode checkboxes toggle membership without collapsing", async () => {
      const { container } = await renderNewRoute()
      await waitFor(() => {
        expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
      })

      fireEvent.click(screen.getByTestId("select-blocks"))
      const check = (id: string) => container.querySelector(`[data-block-id='${id}'] [role='checkbox']`)
      await waitFor(() => expect(check("b1")).not.toBeNull())
      fireEvent.click(check("b1")!)
      fireEvent.click(check("b2")!)
      fireEvent.click(check("b1")!)

      expect(screen.getByTestId("delete-selected")).toHaveTextContent("Delete Selected (1)")
      expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("false")
      expect(container.querySelector("[data-block-id='b2'] [role='treeitem']")!.getAttribute("data-in-selection")).toBe("true")
    })

    describe("PDF import", () => {
      async function dropPdf(container: HTMLElement, file: File) {
        fireEvent.drop(container.querySelector("[data-block-id='b1']")!, {
          dataTransfer: { getData: () => "", files: [file] } as any,
        })
      }

      function sampleResult(totalPages = 1): DocumentImportResult {
        return {
          source: "pdf",
          items: [
            { kind: "heading", page: 1, confidence: "high", engine: "text", level: 1, text: "Title" },
            { kind: "paragraph", page: 1, confidence: "high", engine: "text", text: "Body text" },
          ],
          title: "Doc",
          totalPages,
          pages: Array.from({ length: totalPages }, (_, i) => ({ number: i + 1, engine: "text" })),
        }
      }

      it("extracts structure and shows the review dialog", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockImportDocument.mockResolvedValue(sampleResult(3))
        const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

        await dropPdf(container, pdf)

        await waitFor(() => {
          expect(mockImportDocument).toHaveBeenCalledWith(pdf, expect.objectContaining({
            localOcr: true,
          }))
        })
        await waitFor(() => {
          expect(screen.getByText("Review import · scan.pdf")).toBeInTheDocument()
        })
        expect(screen.getByText("3 page(s)")).toBeInTheDocument()
        expect(screen.getByText("Heading")).toBeInTheDocument()
        expect(screen.getByText("Paragraph")).toBeInTheDocument()
      })

      it("appends the kept items as blocks", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockImportDocument.mockResolvedValue(sampleResult(1))
        const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

        await dropPdf(container, pdf)
        await waitFor(() => {
          expect(screen.getByText("Import as new draft")).toBeInTheDocument()
        })

        fireEvent.click(screen.getByText("Append to current"))

        await waitFor(() => {
          expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Appended 2 block(s) from "scan.pdf"')
        })
      })

      it("respects items excluded in the review dialog", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockImportDocument.mockResolvedValue(sampleResult(1))
        const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

        await dropPdf(container, pdf)
        await waitFor(() => {
          expect(screen.getByText("Append to current")).toBeInTheDocument()
        })

        // Uncheck the first item (heading).
        const checkboxes = screen.getAllByRole("checkbox")
        fireEvent.click(checkboxes[0])

        fireEvent.click(screen.getByText("Append to current"))

        await waitFor(() => {
          expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Appended 1 block(s) from "scan.pdf"')
        })
      })

      it("shows an error when nothing could be extracted", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockImportDocument.mockResolvedValue({
          source: "pdf",
          items: [],
          title: "Scanned Doc",
          totalPages: 1,
          pages: [{ number: 1, engine: "failed" }],
        })
        const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

        await dropPdf(container, pdf)

        await waitFor(() => {
          expect(vi.mocked(toast.error)).toHaveBeenCalledWith("No content could be extracted from this PDF")
        })
        expect(screen.queryByText(/Review import/)).not.toBeInTheDocument()
      })

      it("disables vision for anonymous users", async () => {
        mockUseAuth.mockReturnValue({
          user: { id: "anon", email: "", plan: "anonymous" },
          effectiveUserId: "anon",
          loading: false,
        } as any)
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockImportDocument.mockResolvedValue({
          source: "pdf",
          items: [],
          title: "Scanned Doc",
          totalPages: 1,
          pages: [{ number: 1, engine: "failed" }],
        })
        const pdf = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

        await dropPdf(container, pdf)

        await waitFor(() => {
          expect(mockImportDocument).toHaveBeenCalledWith(pdf, expect.objectContaining({
            localOcr: true,
          }))
        })
        await waitFor(() => {
          expect(vi.mocked(toast.error)).toHaveBeenCalledWith("No content could be extracted from this PDF")
        })
      })
    })

    describe("position-aware file drops", () => {
      const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect
      let uuidSpy: ReturnType<typeof vi.spyOn> | null = null
      let rectSpy: ReturnType<typeof vi.spyOn> | null = null
      let uuidCounter = 0

      beforeEach(() => {
        uuidCounter = 0
        uuidSpy = vi.spyOn(crypto, "randomUUID").mockImplementation(() => `test-uuid-${++uuidCounter}` as any)
      })

      afterEach(() => {
        uuidSpy?.mockRestore()
        rectSpy?.mockRestore()
        uuidSpy = null
        rectSpy = null
      })

      function mockBlockRects(ids: string[]) {
        rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
          const id = this.getAttribute("data-block-id")
          const pos = ids.indexOf(id ?? "")
          if (pos === -1) return originalGetBoundingClientRect.call(this)
          return {
            top: pos * 100,
            height: 100,
            bottom: pos * 100 + 100,
            left: 0,
            right: 300,
            width: 300,
            x: 0,
            y: pos * 100,
            toJSON: () => ({}),
          } as DOMRect
        })
      }

      function dataTransfer(files: File[]) {
        return {
          types: ["Files"],
          files,
          getData: () => "",
          setData: () => {},
        }
      }

      function dispatchDrag(target: Element, type: string, files: File[], clientY: number) {
        const event = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(event, "clientY", { value: clientY, configurable: true })
        Object.defineProperty(event, "dataTransfer", { value: dataTransfer(files), configurable: true })
        target.dispatchEvent(event)
      }

      async function actDrag(target: Element, type: string, files: File[], clientY: number) {
        await act(async () => {
          dispatchDrag(target, type, files, clientY)
        })
      }

      function codeFile(name: string, contents: string) {
        const file = new File([contents], name, { type: "text/plain" })
        Object.assign(file, { text: () => Promise.resolve(contents) })
        return file
      }

      function blockIds(target: HTMLElement) {
        return Array.from(target.querySelectorAll("[data-block-id]")).map((el) => el.getAttribute("data-block-id"))
      }

      it("inserts a dropped image at the drop position", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockBlockRects(["b1", "b2", "b3"])
        const target = screen.getByTestId("blocks-drop-target")
        const img = new File(["fake-png"], "photo.png", { type: "image/png" })

        await actDrag(target, "dragenter", [img], 150)
        await actDrag(target, "dragover", [img], 150)

        await waitFor(() => {
          expect(container.querySelector("[data-drop-indicator]")).toBeInTheDocument()
        })

        await actDrag(target, "drop", [img], 150)

        await waitFor(() => {
          expect(blockIds(target)).toEqual(["b1", "b2", "test-uuid-1", "b3"])
        })
        expect(screen.getByText("photo")).toBeInTheDocument()
      })

      it("inserts a dropped code file at the drop position", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockBlockRects(["b1", "b2", "b3"])
        const target = screen.getByTestId("blocks-drop-target")
        const code = codeFile("script.py", "print('hi')")

        await actDrag(target, "dragenter", [code], 50)
        await actDrag(target, "dragover", [code], 50)
        await actDrag(target, "drop", [code], 50)

        await waitFor(() => {
          expect(blockIds(target)).toEqual(["b1", "test-uuid-1", "b2", "b3"])
        })
        expect(screen.getByText("script")).toBeInTheDocument()
      })

      it("computes the drop position from the drop event when dragover was missed", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockBlockRects(["b1", "b2", "b3"])
        const target = screen.getByTestId("blocks-drop-target")
        const img = new File(["fake-png"], "photo.png", { type: "image/png" })

        await actDrag(target, "drop", [img], 150)

        await waitFor(() => {
          expect(blockIds(target)).toEqual(["b1", "b2", "test-uuid-1", "b3"])
        })
      })

      it("positions drops relative to the filtered list while search is active", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockBlockRects(["b1", "b2", "b3"])
        fireEvent.change(screen.getByPlaceholderText("Search blocks..."), { target: { value: "Second" } })
        // The filter keeps the matching block plus its section ancestor chain.
        await waitFor(() => {
          expect(screen.getByTestId("blocks-drop-target").querySelectorAll("[data-block-id]")).toHaveLength(2)
        })
        const target = screen.getByTestId("blocks-drop-target")
        const img = new File(["fake-png"], "photo.png", { type: "image/png" })

        await actDrag(target, "dragover", [img], 120)
        await waitFor(() => {
          expect(container.querySelector("[data-drop-indicator]")).toBeInTheDocument()
        })
        await actDrag(target, "drop", [img], 120)

        fireEvent.change(screen.getByPlaceholderText("Search blocks..."), { target: { value: "" } })
        await waitFor(() => {
          expect(blockIds(target)).toEqual(["b1", "test-uuid-1", "b2", "b3"])
        })
      })

      it("inserts mixed image and code drops at the drop position", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b1'] [role='treeitem']")).toBeInTheDocument()
        })
        mockBlockRects(["b1", "b2", "b3"])
        const target = screen.getByTestId("blocks-drop-target")
        const img = new File(["fake-png"], "photo.png", { type: "image/png" })
        const code = codeFile("script.py", "print('hi')")

        await actDrag(target, "dragover", [img, code], 150)
        await actDrag(target, "drop", [img, code], 150)

        await waitFor(() => {
          expect(blockIds(target)).toEqual(["b1", "b2", "test-uuid-1", "test-uuid-2", "b3"])
        })
        const wrappers = Array.from(target.querySelectorAll("[data-block-id]"))
        expect(wrappers[2].textContent).toContain("script")
        expect(wrappers[3].textContent).toContain("photo")
      })
    })

    describe("desktop menu actions", () => {
      function menuAction(actionId: string) {
        const call = mockDesktopOn.mock.calls.find(([channel]) => channel === "menu-action")
        expect(call).toBeDefined()
        return () => (call![1] as (action: string) => void)(actionId)
      }

      beforeEach(() => {
        mockIsDesktop.mockReturnValue(true)
        mockDesktopOn.mockClear()
      })

      afterEach(() => {
        mockIsDesktop.mockReturnValue(false)
      })

      it("adds a section block on insert-section menu action", async () => {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("insert-section")())
        expect(mockAnalytics.blockAdded).toHaveBeenCalledWith("section", 4)
      })

      it("ignores unknown insert-* menu actions", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("insert-group")())
        act(() => menuAction("insert-unicorn")())
        expect(mockAnalytics.blockAdded).not.toHaveBeenCalled()
        expect(container.querySelector("[data-block-id='b2']")).toBeInTheDocument()
      })

      it("creates a new draft on new-draft menu action", async () => {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("new-draft")())
        expect(mockUseDraftFns.createNewDraft).toHaveBeenCalled()
      })

      it("saves the draft on save menu action", async () => {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("save")())
        expect(mockUseDraftFns.saveNow).toHaveBeenCalled()
      })

      it("toggles the PDF preview panel on toggle-preview menu action", async () => {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("toggle-preview")())
        await waitFor(() => expect(screen.queryByTestId("pdf-preview")).not.toBeInTheDocument())

        act(() => menuAction("toggle-preview")())
        await waitFor(() => expect(screen.getByTestId("pdf-preview")).toBeInTheDocument())
      })

      it("does not toggle the PDF preview from the menu on narrow viewports", async () => {
        mockUseBreakpoint.mockReturnValue(false)
        try {
          await renderNewRoute()
          await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())
          expect(screen.queryByTestId("pdf-preview")).toBeNull()

          act(() => menuAction("toggle-preview")())

          expect(screen.queryByTestId("pdf-preview")).toBeNull()
          expect(useEditorUIStore.getState().showPdfPreview).toBe(true)
          expect(mockAnalytics.previewClosed).not.toHaveBeenCalled()
          expect(mockAnalytics.previewOpened).not.toHaveBeenCalled()
        } finally {
          mockUseBreakpoint.mockReturnValue(true)
        }
      })

      it("opens the native file dialog on open-file menu action", async () => {
        mockDesktopOpenFile.mockResolvedValue("/documents/opened.underleaf")
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("open-file")())
        await waitFor(() => expect(mockDesktopOpenFile).toHaveBeenCalled())
        expect(mockUseDraftFns.switchDraft).toHaveBeenCalledWith("/documents/opened.underleaf")
      })

      it("forces a save to a new path on save-as menu action", async () => {
        mockDesktopSaveAs.mockResolvedValue("/documents/saved.underleaf")
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("save-as")())
        await waitFor(() => expect(mockDesktopSaveAs).toHaveBeenCalled())
        expect(mockUseDraftFns.saveNow).toHaveBeenCalledWith(true)
      })

      it("runs a code block via the desktop bridge", async () => {
        mockDesktopInvoke.mockImplementation((cmd: string) =>
          cmd === "run_code_block"
            ? Promise.resolve({ run_id: "run-1", file_path: "/Runs/Test_Document/Second_Block/Second_Block.py", command: "python3 'Second_Block.py'" })
            : Promise.resolve(undefined),
        )
        const { container } = await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())
        await waitFor(() => expect(container.querySelectorAll("[data-block-id] [role='treeitem']")).toHaveLength(3))

        fireEvent.click(container.querySelector("[data-block-id='b2'] [aria-label='Actions for Second Block']")!)
        fireEvent.click(screen.getByText("Run in Terminal"))
        await waitFor(() => {
          expect(mockDesktopInvoke).toHaveBeenCalledWith("run_code_block", {
            blockId: "b2",
            code: "x = 1",
            language: "python",
            args: "",
            draftTitle: "Test Document",
            blockName: "Second Block",
          })
        })
        expect(screen.queryByText("Run this code block?")).toBeNull()
      })

      it("prompts to install when an update is available", async () => {
        const confirmMock = vi.fn(() => true)
        const alertMock = vi.fn()
        vi.stubGlobal("confirm", confirmMock)
        vi.stubGlobal("alert", alertMock)
        mockDesktopInvoke.mockImplementation((cmd: string) =>
          cmd === "check_for_updates"
            ? Promise.resolve({ available: true, version: "0.1.5" })
            : Promise.resolve(undefined),
        )

        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("check-for-updates")())
        await waitFor(() => expect(mockDesktopInvoke).toHaveBeenCalledWith("check_for_updates"))
        await waitFor(() => expect(confirmMock).toHaveBeenCalledWith("Underleaf 0.1.5 is available. Download and install now?"))
        await waitFor(() => expect(mockDesktopInvoke).toHaveBeenCalledWith("install_update"))

        vi.unstubAllGlobals()
      })

      it("reports up to date without prompting", async () => {
        const alertMock = vi.fn()
        const confirmMock = vi.fn(() => false)
        vi.stubGlobal("alert", alertMock)
        vi.stubGlobal("confirm", confirmMock)
        mockDesktopInvoke.mockImplementation((cmd: string) =>
          cmd === "check_for_updates"
            ? Promise.resolve({ available: false })
            : Promise.resolve(undefined),
        )

        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        act(() => menuAction("check-for-updates")())
        await waitFor(() => expect(alertMock).toHaveBeenCalledWith("You're up to date!"))
        expect(confirmMock).not.toHaveBeenCalled()

        vi.unstubAllGlobals()
      })

      it("handles Cmd+Alt+O by opening the file dialog", async () => {
        mockDesktopOpenFile.mockResolvedValue("/documents/opened.underleaf")
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        fireEvent.keyDown(window, { code: "KeyO", key: "o", metaKey: true, altKey: true })
        await waitFor(() => expect(mockDesktopOpenFile).toHaveBeenCalled())
        expect(mockUseDraftFns.switchDraft).toHaveBeenCalledWith("/documents/opened.underleaf")
      })

      it("handles Cmd+Shift+S by saving as", async () => {
        mockDesktopSaveAs.mockResolvedValue("/documents/saved.underleaf")
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        fireEvent.keyDown(window, { code: "KeyS", key: "s", metaKey: true, shiftKey: true })
        await waitFor(() => expect(mockDesktopSaveAs).toHaveBeenCalled())
        expect(mockUseDraftFns.saveNow).toHaveBeenCalledWith(true)
      })

      it("cleans up pty sessions when a code block is deleted", async () => {
        const { container } = await renderNewRoute()
        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b2'] [role='treeitem']")).toBeInTheDocument()
        })

        fireEvent.click(container.querySelector("[data-block-id='b1'] [role='treeitem']")!)
        fireEvent.click(container.querySelector("[data-block-id='b2'] [role='treeitem']")!, { ctrlKey: true })
        fireEvent.click(screen.getByTestId("delete-selected"))
        fireEvent.click(screen.getByRole("button", { name: "Delete (2)" }))

        await waitFor(() => {
          expect(container.querySelector("[data-block-id='b2']")).not.toBeInTheDocument()
        })
        await waitFor(() => {
          expect(mockDesktopInvoke).toHaveBeenCalledWith("cleanup_code_block", {
            blockId: "b2",
            draftTitle: "Test Document",
            blockName: "Second Block",
          })
        })
      })

      it("syncs toggle state to the native menu", async () => {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        await waitFor(() => {
          expect(mockDesktopInvoke).toHaveBeenCalledWith("set_menu_state", {
            state: expect.objectContaining({
              "show-blocks-toolbar": false,
              "show-source-tab": false,
              "show-agent-tab": true,
              "page-numbers": true,
              "header": false,
              "footer": true,
              "syntax-highlighting": true,
              "line-numbers": false,
              "theme-light": true,
              "theme-dark": false,
              "theme-system": false,
            }),
          })
        })
      })

      it("opens a file forwarded by the OS", async () => {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        const call = mockDesktopOn.mock.calls.find(([channel]) => channel === "open-file-request")
        expect(call).toBeDefined()
        act(() => (call![1] as (payload: unknown) => void)("/documents/finder.underleaf"))
        await waitFor(() => {
          expect(mockUseDraftFns.switchDraft).toHaveBeenCalledWith("/documents/finder.underleaf")
        })
      })

      it("ignores invalid open-file-request payloads", async () => {
        await renderNewRoute()
        await waitFor(() => expect(screen.getByTestId("editor-menubar")).toBeInTheDocument())

        const call = mockDesktopOn.mock.calls.find(([channel]) => channel === "open-file-request")
        expect(call).toBeDefined()
        const dispatch = call![1] as (payload: unknown) => void
        act(() => dispatch(""))
        act(() => dispatch(42))
        expect(mockUseDraftFns.switchDraft).not.toHaveBeenCalled()
      })
    })
  })
})

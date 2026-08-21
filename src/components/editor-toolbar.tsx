"use client"
import { useRef, useLayoutEffect, useState } from "react"

import { IconContext } from "@phosphor-icons/react"
import {
  ArrowCounterClockwiseIcon,
  ArrowClockwiseIcon,
  PlayIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  SpinnerGapIcon,
  CaretDownIcon,
  ClockCounterClockwiseIcon,
  DotsThreeIcon,
  QuestionIcon,
  SquaresFourIcon,
  PlusIcon,
  SlidersIcon,
  UploadIcon,
  CheckIcon,
  TrashIcon,
  TerminalIcon,
  SunIcon,
  MoonIcon,
  MonitorIcon,
  CheckSquareIcon,
  BookIcon,
  SignInIcon,
  MagnifyingGlassIcon,
  HouseIcon,
  ListIcon,
  ImageIcon,
  CopyIcon,
  RocketIcon,
  CornersOutIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { SignInDialog } from "@/components/sign-in-dialog"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { AccountSettings } from "@/components/account-settings"
import { useDraftStore } from "@/lib/draft-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { useTheme } from "@/lib/theme-provider"
import { useAuth } from "@/lib/auth"
import { useUploadStore, hasUploadingImages } from "@/lib/upload-store"
import { useCommandMenu } from "@/components/command-menu"
import { modDisplay } from "@/lib/platform"
import { isDesktop, isMacOS } from "@/lib/desktop-env"
import { cn } from "@/lib/utils"
import { PdfOptionsSubmenu } from "@/components/pdf-options-submenu"
import { DocumentHealth } from "@/components/document-health"
import { DocumentOutline } from "@/components/document-outline"

interface EditorToolbarProps {
  compilePending: boolean
  onUndo: () => void
  onRedo: () => void
  onCompile: () => void
  onDownload: () => void
  onExportDocx: () => void
  onExportMarkdown: () => void
  onExportHtml: () => void
  onExportUnderleaf: () => void
  onOpenVersionHistory: () => void
  onNewDraft: () => void
  onNewFromTemplate?: () => void
  onSave: () => void
  onSaveAsTemplate?: () => void
  onImportUnderleaf: () => void
  onImportPdf: () => void
  onImportDocx: () => void
  onImportImage: () => void
  onToggleSettings: () => void
  onStartSelection?: () => void
  onDeselectAll?: () => void
  onDeleteSelected?: () => void
  onDuplicateSelected?: () => void
  selectionMode?: boolean
  checkedCount?: number
  onToggleTerminal?: () => void
  terminalActive?: boolean
  onTogglePdfPreview?: () => void
  pdfPreviewActive?: boolean
  onReplayTour?: () => void
  onOpenMobileBlocks?: () => void
  onOpenPreview?: () => void
  hasUnviewedBlocks?: boolean
  hasUnviewedCompile?: boolean
  onEnterFocusMode?: () => void
  onDuplicateBlock?: (id: string) => void
  onMoveBlockToTop?: (id: string) => void
  onMoveBlockToBottom?: (id: string) => void
}

export function EditorToolbar({
  compilePending,
  onUndo,
  onRedo,
  onCompile,
  onDownload,
  onExportDocx,
  onExportMarkdown,
  onExportHtml,
  onExportUnderleaf,
  onOpenVersionHistory,
  onNewDraft,
  onNewFromTemplate,
  onSave,
  onSaveAsTemplate,
  onImportUnderleaf,
  onImportPdf,
  onImportDocx,
  onImportImage,
  onToggleSettings,
  onStartSelection,
  onDeselectAll,
  onDeleteSelected,
  onDuplicateSelected,
  selectionMode,
  checkedCount = 0,
  onToggleTerminal,
  terminalActive,
  onTogglePdfPreview,
  pdfPreviewActive,
  onReplayTour,
  onOpenMobileBlocks,
  onOpenPreview,
  hasUnviewedBlocks,
  hasUnviewedCompile,
  onEnterFocusMode,
  onDuplicateBlock,
  onMoveBlockToTop,
  onMoveBlockToBottom,
}: EditorToolbarProps) {
  const canUndo = useDraftStore((s) => s.canUndo)
  const canRedo = useDraftStore((s) => s.canRedo)
  const title = useDraftStore((s) => s.title)
  const setTitle = useDraftStore((s) => s.setTitle)
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads))
  const disableActions = compilePending || isUploadingImages
  const cmdMenu = useCommandMenu()
  const { theme, setTheme } = useTheme()
  const { user } = useAuth()
  const pdfOptions = useDraftStore((s) => s.pdfOptions)
  const setPdfOptions = useDraftStore((s) => s.setPdfOptions)
  const showBlockDock = useEditorUIStore((s) => s.showBlockDock)
  const setShowBlockDock = useEditorUIStore((s) => s.setShowBlockDock)
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  const setShowBlockIconColors = useEditorUIStore((s) => s.setShowBlockIconColors)
  const leftPanelWidth = useEditorUIStore((s) => s.leftPanelWidth)
  const rightPanelWidth = useEditorUIStore((s) => s.rightPanelWidth)
  const isDesktopEnv = isDesktop()
  const isMac = isMacOS()

  const toolbarRef = useRef<HTMLDivElement>(null)
  const leftGroupRef = useRef<HTMLDivElement>(null)
  const rightGroupRef = useRef<HTMLDivElement>(null)
  const [titleMarginLeft, setTitleMarginLeft] = useState(0)
  const [signInOpen, setSignInOpen] = useState(false)

  useLayoutEffect(() => {
    if (!toolbarRef.current || !leftGroupRef.current || !rightGroupRef.current) return
    const toolbarWidth = toolbarRef.current.offsetWidth
    const leftWidth = leftGroupRef.current.offsetWidth
    const rightWidth = rightGroupRef.current.offsetWidth
    const editorCenter = leftPanelWidth + (toolbarWidth - leftPanelWidth - (pdfPreviewActive ? rightPanelWidth + 6 : 0)) / 2
    const flexCenter = leftWidth + (toolbarWidth - leftWidth - rightWidth) / 2
    setTitleMarginLeft(editorCenter - flexCenter)
  }, [leftPanelWidth, pdfPreviewActive, rightPanelWidth])

  return (
    <IconContext.Provider value={{ weight: isMac ? "regular" : "duotone" }}>
      <div
        ref={toolbarRef}
        data-drag-region={isDesktopEnv ? true : undefined}
        className={cn(
          "flex items-center h-11 px-2 gap-1 md:mt-1.5 shrink-0 bg-background dark:bg-background md:bg-muted md:dark:bg-card",
          isMac && "pl-[80px] mac:h-10 mac:mt-0 mac:bg-transparent mac:dark:bg-transparent",
        )}
      >
        <div ref={leftGroupRef} className="flex items-center gap-1">
        {/* Blocks (mobile) */}
        {onOpenMobileBlocks && (
          <div className="md:hidden">
            <Button variant="secondary" size="icon" onClick={onOpenMobileBlocks} aria-label="Blocks" className="relative" data-cuelume-press>
              <ListIcon className="size-4" />
              {hasUnviewedBlocks && (
                <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-2 ring-background animate-pulse" />
              )}
            </Button>
          </div>
        )}

        {/* Home (web only) */}
        {!isDesktopEnv && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="secondary" size="default" onClick={() => window.open("/home", "_self")} aria-label="Home" className="gap-1.5">
                  <HouseIcon className="size-4" />
                  <span className="text-xs hidden md:inline">Home</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">Home</TooltipContent>
          </Tooltip>
        )}

        {/* Avatar + Name */}
        <div className="ml-0.5">
          {user ? (
            <AccountSettings>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button variant="secondary" size="default" className="gap-1.5 rounded-full px-2">
                      <Avatar className="size-5">
                        {user.avatar_url ? (
                          <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
                        ) : (
                          <AvatarFallback className="text-[10px]">{user.email.charAt(0).toUpperCase()}</AvatarFallback>
                        )}
                      </Avatar>
                      <span className="text-xs font-medium text-foreground max-w-[100px] truncate">{user.name ?? user.email}</span>
                    </Button>
                  }
                />
                <TooltipContent side="bottom">Account</TooltipContent>
              </Tooltip>
            </AccountSettings>
          ) : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => setSignInOpen(true)}
                  >
                    <SignInIcon className="size-4" />
                  </Button>
                }
              />
              <TooltipContent side="bottom">Sign in</TooltipContent>
            </Tooltip>
          )}
        </div>

        <div className="w-px h-5 bg-border mx-1.5 hidden md:block" />

        {/* Undo / Redo */}
        <div className="hidden md:flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="secondary" size="icon" onClick={onUndo} disabled={!canUndo} aria-label="Undo">
                  <ArrowCounterClockwiseIcon className="size-4" />
                </Button>
              }
            />
            <TooltipContent side="bottom">Undo ({modDisplay("Cmd+Z")})</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="secondary" size="icon" onClick={onRedo} disabled={!canRedo} aria-label="Redo">
                  <ArrowClockwiseIcon className="size-4" />
                </Button>
              }
            />
            <TooltipContent side="bottom">Redo ({modDisplay("Cmd+Shift+Z")})</TooltipContent>
          </Tooltip>
        </div>
        </div>

        <div className="flex-1" />

        {/* Title — roughly centered over the editor content area */}
        <div className="hidden md:flex justify-center min-w-0 flex-1" style={{ marginLeft: titleMarginLeft }}>
          <Input
            value={title || ""}
            onChange={(e) => setTitle(e.target.value.slice(0, 100))}
            placeholder="Untitled"
            className="h-7 text-sm font-medium text-center border-none bg-transparent dark:bg-transparent hover:bg-muted/40 focus:bg-background dark:focus:bg-transparent focus:ring-1 focus:ring-ring/40 transition-colors px-2 py-0 shadow-none truncate max-w-[260px]"
          />
        </div>

        <div className="flex-1" />

        <div ref={rightGroupRef} className="flex items-center gap-1">

        {onEnterFocusMode && (
          <Tooltip>
            <TooltipTrigger render={<Button variant="secondary" size="icon" onClick={onEnterFocusMode} aria-label="Enter focus mode"><CornersOutIcon className="size-4" /></Button>} />
            <TooltipContent side="bottom">Focus mode ({modDisplay("Cmd+Shift+F")})</TooltipContent>
          </Tooltip>
        )}

        <DocumentOutline
          onDuplicateBlock={onDuplicateBlock}
          onMoveBlockToTop={onMoveBlockToTop}
          onMoveBlockToBottom={onMoveBlockToBottom}
        />
        <DocumentHealth onRetrySave={onSave} />

        {/* Cmd+K */}
        <div className="hidden md:flex">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="secondary"
                  size="default"
                  onClick={() => cmdMenu.setOpen(true)}
                  className="gap-1 text-xs text-muted-foreground"
                  aria-label="Commands"
                >
                  <MagnifyingGlassIcon className="size-3.5" />
                  <kbd className="inline-flex items-center gap-0.5 rounded-md border border-border bg-muted px-1.5 py-0.5 text-[10px] font-mono font-medium text-muted-foreground">
                    {modDisplay("Cmd+Shift+K")}
                  </kbd>
                </Button>
              }
            />
            <TooltipContent side="bottom">Command palette</TooltipContent>
          </Tooltip>
        </div>

        {/* Version History */}
        <div className="hidden md:flex">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="secondary" size="default" onClick={onOpenVersionHistory} aria-label="Version History" className="gap-1.5">
                  <ClockCounterClockwiseIcon className="size-4" />
                  <span className="text-xs">History</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">Version History ({modDisplay("Cmd+Alt+Y")})</TooltipContent>
          </Tooltip>
        </div>

        {/* Compile split button */}
        <div className="hidden md:flex items-center">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="default"
                  size="default"
                  onClick={onCompile}
                  disabled={disableActions}
                  aria-label={isUploadingImages ? "Uploading images" : compilePending ? "Compiling" : "Compile PDF"}
                  className="rounded-r-none gap-1.5 shadow-sm"
                  data-tour="compile"
                >
                  {disableActions ? (
                    <SpinnerGapIcon className="size-4 animate-spin" />
                  ) : (
                    <PlayIcon className="size-4" />
                  )}
                  <span className="text-xs font-medium">
                    {isUploadingImages ? "Uploading…" : compilePending ? "Compiling…" : "Compile"}
                  </span>
                </Button>
              }
            />
            <TooltipContent side="bottom">
              {isUploadingImages ? "Uploading images…" : compilePending ? "Compiling…" : `Compile PDF (${modDisplay("Cmd+Enter")})`}
            </TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="default"
                  size="default"
                  disabled={disableActions}
                  className="rounded-l-none px-1.5 border-l border-primary-foreground/20"
                  aria-label="More compile options"
                >
                  <CaretDownIcon className="size-3" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={onDownload}>
                <DownloadSimpleIcon className="size-4" />
                <span>Download PDF</span>
                <span className="ml-auto text-xs text-muted-foreground">{modDisplay("Cmd+Shift+Enter")}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onExportDocx}>
                <FileTextIcon className="size-4" />
                <span>Export as Word</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportMarkdown}>
                <FileTextIcon className="size-4" />
                <span>Export as Markdown</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportHtml}>
                <FileTextIcon className="size-4" />
                <span>Export as HTML</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportUnderleaf}>
                <DownloadSimpleIcon className="size-4" />
                <span>Export as .underleaf</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Terminal (desktop only) */}
        {isDesktopEnv && onToggleTerminal && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="secondary"
                  size="default"
                  onClick={onToggleTerminal}
                  aria-label="Toggle Terminal"
                  aria-pressed={terminalActive}
                  className={cn("gap-1.5", terminalActive && "bg-secondary shadow-inner ring-1 ring-inset ring-border")}
                >
                  <TerminalIcon className="size-4" />
                  <span className="text-xs">Terminal</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">{terminalActive ? "Hide Terminal" : "Terminal"}</TooltipContent>
          </Tooltip>
        )}

        {/* Preview (mobile) */}
        {onOpenPreview && (
          <div className="md:hidden">
            <Button variant="secondary" size="default" onClick={onOpenPreview} aria-label="Preview" className="gap-1.5 relative" data-cuelume-press>
              <FileTextIcon className="size-4" />
              <span className="text-xs">Preview</span>
              {hasUnviewedCompile && (
                <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-2 ring-background animate-pulse" />
              )}
            </Button>
          </div>
        )}

        {/* Overflow menu (farthest right) */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="secondary" size="icon" aria-label="More actions">
                <DotsThreeIcon className="size-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={() => onNewDraft()}>
              <PlusIcon className="size-4" />
              <span>New Document</span>
            </DropdownMenuItem>
            {onNewFromTemplate && (
              <DropdownMenuItem onClick={onNewFromTemplate}>
                <SquaresFourIcon className="size-4" />
                <span>New from Template</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onSave}>
              <CheckIcon className="size-4" />
              <span>Save</span>
              <span className="ml-auto text-xs text-muted-foreground">{modDisplay("Cmd+S")}</span>
            </DropdownMenuItem>
            {onSaveAsTemplate && (
              <DropdownMenuItem onClick={onSaveAsTemplate}>
                <BookIcon className="size-4" />
                <span>Save as Template</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onUndo} disabled={!canUndo}>
              <ArrowCounterClockwiseIcon className="size-4" />
              <span>Undo</span>
              <span className="ml-auto text-xs text-muted-foreground">{modDisplay("Cmd+Z")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onRedo} disabled={!canRedo}>
              <ArrowClockwiseIcon className="size-4" />
              <span>Redo</span>
              <span className="ml-auto text-xs text-muted-foreground">{modDisplay("Cmd+Shift+Z")}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <UploadIcon className="size-4" />
                <span>Import</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-44">
                <DropdownMenuItem onClick={onImportUnderleaf}>
                  <UploadIcon className="size-4" />
                  <span>Import .underleaf</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onImportPdf}>
                  <FileTextIcon className="size-4" />
                  <span>Import PDF</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onImportDocx}>
                  <FileTextIcon className="size-4" />
                  <span>Import Word</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onImportImage}>
                  <ImageIcon className="size-4" />
                  <span>Import Image</span>
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SlidersIcon className="size-4" />
                <span>View</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48">
                <DropdownMenuCheckboxItem
                  checked={pdfOptions.showAgentTab ?? true}
                  onCheckedChange={(show) => setPdfOptions((p) => ({ ...p, showAgentTab: show }))}
                >
                  Show AI Agent Tab
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={showBlockDock}
                  onCheckedChange={setShowBlockDock}
                >
                  Show Block Toolbar
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={pdfPreviewActive ?? false}
                  onCheckedChange={() => onTogglePdfPreview?.()}
                  disabled={!onTogglePdfPreview}
                >
                  Show PDF Preview
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={showBlockIconColors}
                  onCheckedChange={setShowBlockIconColors}
                >
                  Block Icon Colors
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as "light" | "dark" | "system")}>
                  <DropdownMenuRadioItem value="light">
                    <SunIcon className="size-4" />
                    <span>Light</span>
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <MoonIcon className="size-4" />
                    <span>Dark</span>
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <MonitorIcon className="size-4" />
                    <span>System</span>
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <PdfOptionsSubmenu pdfOptions={pdfOptions} setPdfOptions={setPdfOptions} />

            <DropdownMenuItem onClick={onToggleSettings}>
              <SlidersIcon className="size-4" />
              <span>Document Settings</span>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            {!selectionMode && checkedCount <= 1 ? (
              <DropdownMenuItem onClick={onStartSelection}>
                <CheckSquareIcon className="size-4" />
                <span>Select Blocks</span>
              </DropdownMenuItem>
            ) : (
              <>
                {selectionMode && (
                  <DropdownMenuItem onClick={onDeselectAll}>
                    <CheckIcon className="size-4" />
                    <span>Done</span>
                  </DropdownMenuItem>
                )}
                {checkedCount > 0 && (
                  <>
                    <DropdownMenuItem onClick={onDeselectAll}>
                      <CheckIcon className="size-4" />
                      <span>Deselect All</span>
                    </DropdownMenuItem>
                    {onDuplicateSelected && (
                      <DropdownMenuItem onClick={onDuplicateSelected}>
                        <CopyIcon className="size-4" />
                        <span>Duplicate Selected ({checkedCount})</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={onDeleteSelected} className="text-destructive focus:text-destructive">
                      <TrashIcon className="size-4" />
                      <span>Delete Selected ({checkedCount})</span>
                    </DropdownMenuItem>
                  </>
                )}
              </>
            )}

            <DropdownMenuSeparator />

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <QuestionIcon className="size-4" />
                <span>Help</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-44">
                <DropdownMenuItem onClick={() => window.open("/help", "_self")}>
                  <QuestionIcon className="size-4" />
                  <span>Help Center</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => window.open("/help/keyboard-shortcuts", "_self")}>
                  <FileTextIcon className="size-4" />
                  <span>Keyboard Shortcuts</span>
                </DropdownMenuItem>
                {onReplayTour && (
                  <DropdownMenuItem onClick={onReplayTour}>
                    <RocketIcon className="size-4" />
                    <span>Replay Tour</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => window.open("/privacy", "_self")}>
                  <FileTextIcon className="size-4" />
                  <span>Privacy Policy</span>
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
      </div>
      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to save your work to the cloud." />
    </IconContext.Provider>
  )
}

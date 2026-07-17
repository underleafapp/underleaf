import { Book, FileText, Code, Image, HelpCircle, Table, List, Bookmark, Minus, ArrowDownToLine, Sigma, BarChart3, Folder, Play, Download, History, Loader2 } from "lucide-react"
import {
  Menubar,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
  MenubarSub,
  MenubarSubTrigger,
  MenubarSubContent,
  MenubarCheckboxItem,
} from "@/components/ui/menubar"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ModeToggle } from "@/components/mode-toggle"
import { useTheme } from "@/lib/theme-provider"
import type { DraftMeta } from "@/lib/draft-storage"
import type { BlockType } from "@/types/block"

const blockIcon: Record<BlockType, typeof FileText> = {
  cover: Book,
  section: FileText,
  code: Code,
  image: Image,
  problem: HelpCircle,
  table: Table,
  toc: List,
  appendix: Bookmark,
  hr: Minus,
  pagebreak: ArrowDownToLine,
  math: Sigma,
  barchart: BarChart3,
  group: Folder,
}

const structureBlocks: { type: BlockType; label: string }[] = [
  { type: "cover", label: "Cover Page" },
  { type: "toc", label: "Table of Contents" },
  { type: "section", label: "Section" },
  { type: "appendix", label: "Appendix" },
  { type: "pagebreak", label: "Page Break" },
  { type: "hr", label: "Divider" },
]

const contentBlocks: { type: BlockType; label: string }[] = [
  { type: "code", label: "Code Block" },
  { type: "image", label: "Image" },
  { type: "table", label: "Table" },
  { type: "math", label: "Math" },
  { type: "barchart", label: "Bar Chart" },
  { type: "problem", label: "Problem" },
]

interface EditorMenubarProps {
  recentDrafts: DraftMeta[]
  canUndo: boolean
  canRedo: boolean
  showBlockToolbar: boolean
  showSourceTab: boolean
  pageNumbers: boolean
  header: boolean
  footer: boolean
  syntaxHighlighting: boolean
  compilePending: boolean
  onNewDraft: () => void
  onOpenDraft: (id: string) => void
  onSave: () => void
  onUndo: () => void
  onRedo: () => void
  onCompile: () => void
  onDownload: () => void
  onOpenVersionHistory: () => void
  onShowBlockToolbarChange: (show: boolean) => void
  onShowSourceTabChange: (show: boolean) => void
  onPageNumbersChange: (show: boolean) => void
  onHeaderChange: (show: boolean) => void
  onFooterChange: (show: boolean) => void
  onSyntaxHighlightingChange: (show: boolean) => void
  onAddBlock: (type: BlockType) => void
}

export function EditorMenubar({
  recentDrafts,
  canUndo,
  canRedo,
  showBlockToolbar,
  showSourceTab,
  pageNumbers,
  header,
  footer,
  syntaxHighlighting,
  compilePending,
  onNewDraft,
  onOpenDraft,
  onSave,
  onUndo,
  onRedo,
  onCompile,
  onDownload,
  onOpenVersionHistory,
  onShowBlockToolbarChange,
  onShowSourceTabChange,
  onPageNumbersChange,
  onHeaderChange,
  onFooterChange,
  onSyntaxHighlightingChange,
  onAddBlock,
}: EditorMenubarProps) {
  const { theme, setTheme } = useTheme()

  return (
    <Menubar className="rounded-none border-x-0 border-t-0 px-2 hidden md:flex">
      <MenubarMenu>
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onNewDraft}>
            New Draft
            <MenubarShortcut>⌘N</MenubarShortcut>
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>Open Draft…</MenubarSubTrigger>
            <MenubarSubContent>
              {recentDrafts.length === 0 ? (
                <MenubarItem disabled>No recent drafts</MenubarItem>
              ) : (
                recentDrafts.slice(0, 10).map((d) => (
                  <MenubarItem key={d.id} onClick={() => onOpenDraft(d.id)}>
                    <span className="truncate max-w-48">{d.title}</span>
                  </MenubarItem>
                ))
              )}
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarItem onClick={onSave}>
            Save
            <MenubarShortcut>⌘S</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onCompile}>
            Export PDF
            <MenubarShortcut>⌘⏎</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onDownload}>
            Download PDF
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onOpenVersionHistory}>
            <History className="size-4" />
            Version History
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onUndo} disabled={!canUndo}>
            Undo
            <MenubarShortcut>⌘Z</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onRedo} disabled={!canRedo}>
            Redo
            <MenubarShortcut>⇧⌘Z</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>View</MenubarTrigger>
        <MenubarContent>
          <MenubarGroup>
            <MenubarRadioGroup value={theme} onValueChange={(v) => setTheme(v as "light" | "dark" | "system")}>
              <MenubarRadioItem value="light">Light</MenubarRadioItem>
              <MenubarRadioItem value="dark">Dark</MenubarRadioItem>
              <MenubarRadioItem value="system">System</MenubarRadioItem>
            </MenubarRadioGroup>
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarCheckboxItem checked={showBlockToolbar} onCheckedChange={onShowBlockToolbarChange}>
            Show Blocks Toolbar
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={showSourceTab} onCheckedChange={onShowSourceTabChange}>
            Show Source Tab
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarCheckboxItem checked={pageNumbers} onCheckedChange={onPageNumbersChange}>
            Page Numbers
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={header} onCheckedChange={onHeaderChange}>
            Header
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={footer} onCheckedChange={onFooterChange}>
            Footer
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={syntaxHighlighting} onCheckedChange={onSyntaxHighlightingChange}>
            Syntax Highlighting
          </MenubarCheckboxItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Insert</MenubarTrigger>
        <MenubarContent>
          <MenubarGroup>
            {structureBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className="size-4" />
                  {b.label}
                </MenubarItem>
              )
            })}
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarGroup>
            {contentBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className="size-4" />
                  {b.label}
                </MenubarItem>
              )
            })}
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarItem onClick={() => onAddBlock("group")}>
            <Folder className="size-4" />
            Group
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <div className="ml-auto flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger>
            <Button variant="ghost" size="icon-sm" onClick={onOpenVersionHistory}>
              <History className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Version History</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger>
            <Button variant="outline" size="icon-sm" onClick={onCompile} disabled={compilePending}>
              {compilePending ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{compilePending ? "Compiling..." : "Compile PDF"}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger>
            <Button variant="outline" size="icon-sm" onClick={onDownload} disabled={compilePending}>
              <Download className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{compilePending ? "Compiling..." : "Download PDF"}</TooltipContent>
        </Tooltip>
        <ModeToggle />
      </div>
    </Menubar>
  )
}

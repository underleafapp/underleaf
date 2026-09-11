import { Link } from "@tanstack/react-router"
import {
  HouseSimpleIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SidebarSimpleIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react"
import type { RefObject } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

const NAV_ITEMS = [
  { to: "/home" as const, label: "All Documents", icon: HouseSimpleIcon },
  { to: "/trash" as const, label: "Trash", icon: TrashIcon },
]

export interface SidebarProjectControlsProps {
  contentOnly: boolean
  searchQuery: string
  importAccept: string
  fileInputRef: RefObject<HTMLInputElement | null>
  onSearchChange: (value: string) => void
  onCreateNewDraft: () => void
  onImportFile: (file: File) => void
  onNavigate: (to: "/home" | "/trash") => void
  onClose?: () => void
  onToggleCollapse?: () => void
  isActive: (to: string) => boolean
}

export function SidebarProjectControls({
  contentOnly,
  searchQuery,
  importAccept,
  fileInputRef,
  onSearchChange,
  onCreateNewDraft,
  onImportFile,
  onNavigate,
  onClose,
  onToggleCollapse,
  isActive,
}: SidebarProjectControlsProps) {
  return (
    <>
      {!contentOnly && (
        <div data-drag-region className="flex items-center justify-between pl-4 pr-3 h-13 shrink-0 mac:pl-[76px]">
          <Link to="/home" onClick={() => { onSearchChange(""); onClose?.() }} className="flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors group cursor-pointer">
            <img src="/underleaf-icon.png" alt="Underleaf" className="size-5.5 transition-transform group-hover:scale-105" />
            <span className="text-sm font-semibold tracking-tight text-foreground">Underleaf</span>
          </Link>
          {onToggleCollapse && (
            <Button variant="ghost" size="icon-xs" onClick={onToggleCollapse} title="Collapse sidebar (⌘\\)" aria-label="Collapse sidebar" className="size-7 rounded-lg text-muted-foreground hover:text-foreground hidden md:flex cursor-pointer">
              <SidebarSimpleIcon className="size-4" />
            </Button>
          )}
        </div>
      )}

      <div className={cn("px-3 pb-0 shrink-0 space-y-2", contentOnly ? "pt-2" : "pt-1")}>
        <div className="relative">
          <MagnifyingGlassIcon className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search..."
            aria-label="Search documents and guides"
            className="h-8.5 pl-8 pr-7 text-xs rounded-full border border-border/40 bg-input/30 dark:bg-neutral-800/60 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search"
            onKeyDown={(event) => { if (event.key === "Escape") onSearchChange("") }}
          />
          {searchQuery && (
            <button type="button" onClick={() => onSearchChange("")} title="Clear search" aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer">
              <XIcon className="size-3" />
            </button>
          )}
        </div>
        <Button onClick={onCreateNewDraft} variant="ghost" className="w-full h-8.5 items-center justify-start gap-2.5 rounded-lg px-2.5 text-left text-xs font-medium text-foreground/80 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors cursor-pointer mac-sb-row" size="sm">
          <PlusIcon className="size-3.5 shrink-0 mac-sb-icon text-muted-foreground" weight="bold" />
          <span>New document</span>
        </Button>
      </div>

      <div className="px-3 pb-1 shrink-0 space-y-0.5 pt-0">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <button type="button" key={to} onClick={() => { onSearchChange(""); onClose?.(); onNavigate(to) }} className={cn("flex w-full h-8.5 items-center gap-2.5 px-2.5 rounded-lg transition-colors cursor-pointer text-left text-xs font-medium text-foreground/80 mac-sb-row", isActive(to) ? "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground mac-sb-row-active" : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60")}>
            <Icon className="size-3.5 shrink-0 mac-sb-icon text-muted-foreground" />
            <span>{label}</span>
          </button>
        ))}
        <input ref={fileInputRef} type="file" accept={importAccept} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImportFile(file); event.target.value = "" }} />
      </div>
      <div className="border-t border-border/40 mx-3 my-1" />
    </>
  )
}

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
        <div className="flex items-center justify-between pl-4 pr-3 h-13 shrink-0">
          <Link to="/home" onClick={() => { onSearchChange(""); onClose?.() }} className="flex items-center gap-2.5 rounded-md px-1 py-1 hover:bg-fill-hover transition-colors group cursor-pointer">
            <img src="/underleaf-icon.png" alt="Underleaf" className="size-5.5 transition-transform group-hover:scale-105" />
            <span className="text-sm font-semibold tracking-tight text-foreground">Underleaf</span>
          </Link>
          {onToggleCollapse && (
            <Button variant="ghost" size="icon-xs" onClick={onToggleCollapse} title="Collapse sidebar (⌘\\)" aria-label="Collapse sidebar" className="size-7 rounded-md text-muted-foreground hover:text-foreground hidden md:flex cursor-pointer">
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
            placeholder="Search…"
            aria-label="Search documents and guides"
            className="h-8 pl-8 pr-7 shadow-none"
            onKeyDown={(event) => { if (event.key === "Escape") onSearchChange("") }}
          />
          {searchQuery && (
            <button type="button" onClick={() => onSearchChange("")} title="Clear search" aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer">
              <XIcon className="size-3" />
            </button>
          )}
        </div>
        <Button onClick={onCreateNewDraft} variant="ghost" className="w-full h-8 items-center justify-start gap-2.5 rounded-md px-2.5 text-left text-xs font-medium text-foreground/80 hover:bg-fill-hover transition-colors cursor-pointer" size="sm">
          <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" weight="bold" />
          <span>New document</span>
        </Button>
      </div>

      <div className="px-3 pb-1 shrink-0 space-y-0.5 pt-0">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <button type="button" key={to} onClick={() => { onSearchChange(""); onClose?.(); onNavigate(to) }} className={cn("flex w-full h-8 items-center gap-2.5 px-2.5 rounded-md transition-colors cursor-pointer text-left text-xs font-medium text-foreground/80", isActive(to) ? "bg-fill-pressed text-foreground" : "hover:bg-fill-hover")}>
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span>{label}</span>
          </button>
        ))}
        <input ref={fileInputRef} type="file" accept={importAccept} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImportFile(file); event.target.value = "" }} />
      </div>
      <div className="border-t border-border/40 mx-3 my-1" />
    </>
  )
}

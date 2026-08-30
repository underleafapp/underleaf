"use client"

import type { PlateEditor } from "platejs/react"
import { lazy, Suspense } from "react"
import { SidebarSimpleIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { SidebarResizer } from "@/components/sidebar/sidebar-resizer"
import { cn } from "@/lib/utils"

const PdfLivePreview = lazy(() => import("@/components/pdf-live-preview").then((module) => ({ default: module.PdfLivePreview })))
const ChatSidebar = lazy(() => import("@/components/chat-sidebar").then((module) => ({ default: module.ChatSidebar })))

export type RightSidebarTab = "preview" | "chat"

export interface DocumentRightSidebarProps {
  editor: PlateEditor
  open: boolean
  tab: RightSidebarTab
  width: number
  onOpenChange: (open: boolean) => void
  onTabChange: (tab: RightSidebarTab) => void
  onWidthChange: (width: number) => void
  mobileOpen?: boolean
  onMobileOpenChange?: (open: boolean) => void
  hoverPreview?: boolean
  onHoverPreviewChange?: (hovering: boolean) => void
}

export function DocumentRightSidebar({
  editor,
  open,
  tab,
  width,
  onOpenChange,
  onTabChange,
  onWidthChange,
  mobileOpen = false,
  onMobileOpenChange,
  hoverPreview = false,
  onHoverPreviewChange,
}: DocumentRightSidebarProps) {
  const visible = open || hoverPreview
  const renderPanel = (isMobile = false) => {
    const close = () => {
      if (isMobile) {
        onMobileOpenChange?.(false)
      } else {
        onOpenChange(false)
      }
    }

    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
        <div className="relative flex h-10 shrink-0 items-center justify-center bg-transparent px-2.5">
          <div className="flex w-fit max-w-full min-w-0 items-center gap-0.5 rounded-full border border-border/60 bg-background/30 p-0.5 shadow-xs">
            <button
              type="button"
              aria-label="Preview panel"
              aria-pressed={tab === "preview"}
              onClick={() => onTabChange("preview")}
              className={cn(
                "flex h-7 min-w-0 items-center justify-center rounded-full px-3 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground",
                tab === "preview" && "bg-background text-foreground shadow-xs",
              )}
            >
              <span className="truncate">Preview</span>
            </button>
            <button
              type="button"
              aria-label="AI agent panel"
              aria-pressed={tab === "chat"}
              onClick={() => onTabChange("chat")}
              className={cn(
                "flex h-7 min-w-0 items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground",
                tab === "chat" && "bg-background text-foreground shadow-xs",
              )}
            >
              <span className="truncate">AI agent</span>
            </button>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={close}
            title={isMobile ? "Close side panel" : "Collapse sidebar (⌘⇧\\)"}
            aria-label={isMobile ? "Close side panel" : "Collapse sidebar"}
            className="absolute left-2.5 size-7 rounded-lg text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer"
          >
            {isMobile ? <XIcon className="size-4" /> : <SidebarSimpleIcon className="size-4" />}
          </Button>
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          {tab === "preview" ? (
            <div className="absolute inset-0">
              <Suspense fallback={<PreviewLoading />}>
                <PdfLivePreview editor={editor} className="border-l-0 bg-transparent" sidebarSurface />
              </Suspense>
            </div>
          ) : (
            <div className="absolute inset-0">
              <Suspense fallback={<PreviewLoading label="Loading AI agent…" />}>
                <ChatSidebar
                  editor={editor}
                  open={open && tab === "chat"}
                  onOpenChange={onOpenChange}
                  mobileOpen={isMobile ? mobileOpen : undefined}
                  onMobileOpenChange={onMobileOpenChange}
                  contentOnly
                />
              </Suspense>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <>
      <aside
        data-slot="right-sidebar"
        data-state={visible ? "open" : "closed"}
        aria-label="Document side panel"
        style={{ width: visible ? `${width}px` : 0 }}
        onMouseLeave={() => {
          if (hoverPreview) onHoverPreviewChange?.(false)
        }}
        className={cn(
          "relative hidden min-h-0 shrink-0 flex-col overflow-hidden bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent transition-opacity duration-200 ease-in-out md:mt-3 md:flex",
          hoverPreview && !open && "fixed inset-y-0 right-0 z-50 m-0 shadow-xl",
          visible && !hoverPreview ? "pointer-events-auto opacity-100 md:mr-2" : visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        {visible && renderPanel()}
        {visible && !hoverPreview && <SidebarResizer side="left" onWidthChange={onWidthChange} />}
      </aside>

      {onMobileOpenChange && (
        <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
          <SheetContent
            side="right"
            showCloseButton={false}
            className="w-[min(28rem,calc(100vw-1rem))] gap-0 border-l border-border/60 p-0 md:hidden"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>Document side panel</SheetTitle>
            </SheetHeader>
            {mobileOpen && renderPanel(true)}
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}

function PreviewLoading({ label = "Loading PDF preview…" }: { label?: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      <SidebarSimpleIcon className="mr-2 size-4 animate-pulse text-primary" />
      {label}
    </div>
  )
}

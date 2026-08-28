"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { SparkleIcon, XIcon } from "@phosphor-icons/react"
import { AgentChat } from "@/components/agent-chat"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { plateNodesToBlocks, blocksToPlateNodes } from "@/editor/document/block-bridge"
import { useDocumentStore } from "@/editor/document/store"
import { defaultPdfOptions } from "@/lib/pdf-options"
import type { PdfOptions } from "@/lib/api"
import type { Block } from "@/types/block"
import { cn } from "@/lib/utils"

export interface ChatSidebarProps {
  editor: PlateEditor
  open: boolean
  onOpenChange: (open: boolean) => void
  mobileOpen?: boolean
  onMobileOpenChange?: (open: boolean) => void
  viewMode?: "editor" | "split" | "pdf"
  className?: string
}

export function ChatSidebar({
  editor,
  open,
  onOpenChange,
  mobileOpen,
  onMobileOpenChange,
  viewMode: _viewMode = "editor",
  className,
}: ChatSidebarProps) {
  const title = useDocumentStore((s) => s.title)
  const setTitle = useDocumentStore((s) => s.setTitle)
  const draftId = useDocumentStore((s) => s.id)
  const [status, setStatus] = React.useState<"idle" | "thinking" | "waiting" | "compiling">("idle")
  const [pdfOptions, setPdfOptions] = React.useState<PdfOptions>(defaultPdfOptions)

  // Derive blocks from Plate editor
  const blocks = React.useMemo<Block[]>(() => {
    const editorValue = (editor.children || []) as Value
    return plateNodesToBlocks(editorValue)
  }, [editor.children])

  // Handle agent-driven block updates
  const handleBlocksChange = React.useCallback(
    (newBlocks: Block[]) => {
      const newPlateNodes = blocksToPlateNodes(newBlocks)
      editor.tf.withoutNormalizing(() => {
        // Replace all nodes in editor
        for (let i = editor.children.length - 1; i >= 0; i--) {
          editor.tf.removeNodes({ at: [i] })
        }
        editor.tf.insertNodes(newPlateNodes, { at: [0], select: false })
      })
      useDocumentStore.getState().touchContent()
    },
    [editor]
  )

  const handleTitleChange = React.useCallback(
    (newTitle: string) => {
      setTitle(newTitle)
    },
    [setTitle]
  )

  const renderContent = (isMobileSheet = false) => (
    <div className="flex h-full flex-col min-h-0 bg-background overflow-hidden">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5 shrink-0 bg-muted/20">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
            <SparkleIcon weight="fill" className="size-4" />
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-foreground tracking-tight">AI Assistant</span>
              {status === "thinking" && (
                <span className="inline-flex items-center rounded-full bg-primary/10 px-1.5 py-0.2 text-[10px] font-medium text-primary animate-pulse">
                  Thinking…
                </span>
              )}
              {status === "compiling" && (
                <span className="inline-flex items-center rounded-full bg-amber-500/10 px-1.5 py-0.2 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                  Compiling…
                </span>
              )}
            </div>
            <span className="text-[10px] text-muted-foreground truncate">
              {title || "Untitled document"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => {
              if (isMobileSheet) {
                onMobileOpenChange?.(false)
              } else {
                onOpenChange(false)
              }
            }}
            title="Close assistant (⌘J)"
            aria-label="Close assistant"
            className="size-7 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Main Agent Chat Body */}
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        <AgentChat
          blocks={blocks}
          title={title}
          pdfOptions={pdfOptions}
          onBlocksChange={handleBlocksChange}
          onTitleChange={handleTitleChange}
          onPdfOptionsChange={setPdfOptions}
          onStatusChange={setStatus}
          draftId={draftId}
          embedded
          active={isMobileSheet ? Boolean(mobileOpen) : open}
          hideTrigger
        />
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop Right Docked Sidebar */}
      <aside
        data-slot="chat-sidebar"
        data-state={open ? "open" : "closed"}
        aria-label="AI Document Assistant"
        className={cn(
          "hidden md:flex flex-col border-l border-border/60 bg-background transition-[width,opacity] duration-200 ease-in-out shrink-0 overflow-hidden z-20",
          open ? "w-80 lg:w-92 xl:w-96 opacity-100" : "w-0 opacity-0 pointer-events-none border-l-0",
          className
        )}
      >
        {open && renderContent(false)}
      </aside>

      {/* Mobile / Tablet Overlay Sheet */}
      {onMobileOpenChange && (
        <Sheet open={Boolean(mobileOpen)} onOpenChange={onMobileOpenChange}>
          <SheetContent
            side="right"
            showCloseButton={false}
            className="md:hidden w-[min(24rem,calc(100vw-1rem))] p-0 gap-0 border-l border-border/60"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>AI Document Assistant</SheetTitle>
            </SheetHeader>
            {mobileOpen && renderContent(true)}
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}

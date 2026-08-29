"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { CursorIcon, XIcon } from "@phosphor-icons/react"
import { AgentChat } from "@/components/agent-chat"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { plateNodesToBlocks, blocksToPlateNodes } from "@/editor/document/block-bridge"
import { useDocumentStore } from "@/editor/document/store"
import { defaultPdfOptions } from "@/lib/pdf-options"
import type { PdfOptions } from "@/lib/api"
import type { Block } from "@/types/block"
import { cn } from "@/lib/utils"
import { compilePlateToPdf } from "@/editor/export/typst/compile"
import { CompileError } from "@/lib/typst"

export interface ChatSidebarProps {
  editor: PlateEditor
  open: boolean
  onOpenChange: (open: boolean) => void
  mobileOpen?: boolean
  onMobileOpenChange?: (open: boolean) => void
  viewMode?: "editor" | "split" | "pdf"
  /** Render only the assistant content when another shell owns the rail. */
  contentOnly?: boolean
  className?: string
}

export function ChatSidebar({
  editor,
  open,
  onOpenChange,
  mobileOpen,
  onMobileOpenChange,
  viewMode: _viewMode = "editor",
  contentOnly = false,
  className,
}: ChatSidebarProps) {
  const title = useDocumentStore((s) => s.title)
  const setTitle = useDocumentStore((s) => s.setTitle)
  const draftId = useDocumentStore((s) => s.id)
  const variables = useDocumentStore((s) => s.variables)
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
        // Apply an id-based patch. The agent protocol remains Block-shaped,
        // but the editor is updated through native Plate transforms so an
        // unchanged node keeps every plugin field the protocol does not know.
        const currentIds = new Set(editor.children.map((node: any) => node?.id))
        for (let i = editor.children.length - 1; i >= 0; i--) {
          if (!currentIds.has((editor.children[i] as any)?.id) || !newBlocks.some((block) => block.id === (editor.children[i] as any)?.id)) {
            editor.tf.removeNodes({ at: [i] })
          }
        }
        for (let i = 0; i < newPlateNodes.length; i++) {
          const desired = newPlateNodes[i]
          const current = editor.children[i] as any
          if (!current) {
            editor.tf.insertNodes(desired, { at: [i], select: false })
            continue
          }
          if (current?.id === (desired as any)?.id) {
            if (typeof editor.tf.setNodes === "function") editor.tf.setNodes(desired as any, { at: [i] })
            continue
          }
          editor.tf.removeNodes({ at: [i] })
          editor.tf.insertNodes(desired, { at: [i], select: false })
        }
        if (editor.children.length < newPlateNodes.length) {
          editor.tf.insertNodes(newPlateNodes.slice(editor.children.length), { at: [editor.children.length], select: false })
        }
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

  const handleComplete = React.useCallback(async (_nextBlocks: Block[], nextTitle: string, nextPdfOptions: PdfOptions) => {
    // The agent protocol remains Block-shaped for compatibility, but the
    // editor and compiler both consume the same current Plate tree. The
    // native patch above has already applied the accepted changes by the time
    // the agent asks us to compile.
    const value = editor.children as Value
    try {
      const result = await compilePlateToPdf(value, {
        title: nextTitle,
        publishing: { ...nextPdfOptions },
        variables,
      })
      return { success: true, sourceMap: result.sourceMap, diagnostics: result.diagnostics }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Compilation failed"
      return {
        success: false,
        error: message,
        sourceMap: error instanceof CompileError ? error.sourceMap : undefined,
        diagnostics: error instanceof CompileError ? error.diagnostics : undefined,
      }
    }
  }, [editor, variables])

  const renderContent = (isMobileSheet = false) => (
    <div className={cn(
      "flex h-full flex-col min-h-0 overflow-hidden",
      contentOnly ? "bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent" : "bg-background",
    )}>
      {!contentOnly && (
        <div className="flex items-center justify-between border-b border-border/60 bg-muted/20 px-4 py-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
              <CursorIcon weight="fill" className="size-4" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold text-foreground tracking-tight">AI Agent</span>
              {status === "thinking" && <span className="text-[10px] text-primary animate-pulse">Thinking…</span>}
              {status === "compiling" && <span className="text-[10px] text-amber-600 dark:text-amber-400">Compiling…</span>}
              <span className="text-[10px] text-muted-foreground truncate">{title || "Untitled document"}</span>
            </div>
          </div>

          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => {
              if (isMobileSheet) onMobileOpenChange?.(false)
              else onOpenChange(false)
            }}
            title="Close AI agent (⌘J)"
            aria-label="Close AI agent"
            className="size-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Main Agent Chat Body */}
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
        <AgentChat
          blocks={blocks}
          title={title}
          pdfOptions={pdfOptions}
          onBlocksChange={handleBlocksChange}
          onTitleChange={handleTitleChange}
          onPdfOptionsChange={setPdfOptions}
          onStatusChange={setStatus}
          onComplete={handleComplete}
          draftId={draftId}
          embedded
          active={isMobileSheet ? Boolean(mobileOpen) : open}
          hideTrigger
        />
      </div>
    </div>
  )

  if (contentOnly) {
    return renderContent(Boolean(mobileOpen))
  }

  return (
    <>
      {/* Desktop Right Docked Sidebar */}
      <aside
        data-slot="chat-sidebar"
        data-state={open ? "open" : "closed"}
        aria-label="AI Document Agent"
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
              <SheetTitle>AI Document Agent</SheetTitle>
            </SheetHeader>
            {mobileOpen && renderContent(true)}
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}

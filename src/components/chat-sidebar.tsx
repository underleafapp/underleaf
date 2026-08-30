"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { CursorIcon, XIcon } from "@phosphor-icons/react"
import { AgentChat, type PlateAgentOperation } from "@/components/agent-chat"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useDocumentStore } from "@/editor/document/store"
import type { PublishingSettings } from "@/editor/document/schema"
import { cn } from "@/lib/utils"
import { compilePlateToPdf } from "@/editor/export/typst/compile"
import { CompileError } from "@/lib/compile-errors"

export interface ChatSidebarProps {
  editor: PlateEditor
  open: boolean
  onOpenChange: (open: boolean) => void
  mobileOpen?: boolean
  onMobileOpenChange?: (open: boolean) => void
  viewMode?: "editor" | "split" | "pdf"
  contentOnly?: boolean
  className?: string
}

export function ChatSidebar({ editor, open, onOpenChange, mobileOpen, onMobileOpenChange, contentOnly = false, className }: ChatSidebarProps) {
  const title = useDocumentStore((state) => state.title)
  const setTitle = useDocumentStore((state) => state.setTitle)
  const publishing = useDocumentStore((state) => state.publishing)
  const setPublishing = useDocumentStore((state) => state.setPublishing)
  const draftId = useDocumentStore((state) => state.id)
  const variables = useDocumentStore((state) => state.variables)
  const contentRevision = useDocumentStore((state) => state.globalRevision)
  const [status, setStatus] = React.useState<"idle" | "thinking" | "waiting" | "compiling">("idle")
  void contentRevision

  const applyOperation = React.useCallback((operation: PlateAgentOperation) => {
    const topLevel = editor.children as Value
    const nodeId = (node: unknown) => typeof node === "object" && node !== null && typeof (node as { id?: unknown }).id === "string"
      ? (node as { id: string }).id
      : undefined
    const indexOf = (id?: string) => id ? topLevel.findIndex((node) => nodeId(node) === id) : -1

    editor.tf.withoutNormalizing(() => {
      switch (operation.type) {
        case "insertNodes": {
          const nodes = Array.isArray(operation.nodes) ? operation.nodes : []
          const target = indexOf(operation.beforeId ?? operation.afterId)
          const index = target < 0 ? topLevel.length : target + (operation.afterId ? 1 : 0)
          if (nodes.length) editor.tf.insertNodes(nodes, { at: [index], select: false })
          break
        }
        case "replaceNode": {
          const index = indexOf(operation.nodeId)
          if (index >= 0 && operation.node) {
            editor.tf.removeNodes({ at: [index] })
            editor.tf.insertNodes(operation.node as Value[number], { at: [index], select: false })
          }
          break
        }
        case "removeNodes": {
          const indices = (operation.nodeIds ?? []).map(indexOf).filter((index) => index >= 0).sort((a, b) => b - a)
          for (const index of indices) editor.tf.removeNodes({ at: [index] })
          break
        }
        case "moveNodes": {
          const movingIds = new Set(operation.nodeIds ?? [])
          const moving = topLevel.filter((node) => movingIds.has(nodeId(node) ?? ""))
          const remaining = topLevel.filter((node) => !movingIds.has(nodeId(node) ?? ""))
          const target = operation.beforeId ?? operation.afterId
          const targetIndex = target ? remaining.findIndex((node) => nodeId(node) === target) : -1
          const insertAt = targetIndex < 0 ? remaining.length : targetIndex + (operation.afterId ? 1 : 0)
          const indices = topLevel.map((node, index) => movingIds.has(nodeId(node) ?? "") ? index : -1).filter((index) => index >= 0).sort((a, b) => b - a)
          for (const index of indices) editor.tf.removeNodes({ at: [index] })
          if (moving.length) editor.tf.insertNodes(moving, { at: [insertAt], select: false })
          break
        }
        case "setTitle":
          if (typeof operation.title === "string") setTitle(operation.title)
          break
        case "setPublishing":
          if (operation.publishing) setPublishing((previous) => ({ ...previous, ...operation.publishing }))
          break
      }
    })
    if (["insertNodes", "replaceNode", "removeNodes", "moveNodes"].includes(operation.type ?? "")) useDocumentStore.getState().touchContent()
  }, [editor, setPublishing, setTitle])

  const compile = React.useCallback(async (nextTitle: string, nextPublishing: PublishingSettings) => {
    try {
      const result = await compilePlateToPdf(editor.children as Value, { title: nextTitle, publishing: nextPublishing, variables })
      return { success: true, sourceMap: result.sourceMap, diagnostics: result.diagnostics }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Compilation failed", sourceMap: error instanceof CompileError ? error.sourceMap : undefined, diagnostics: error instanceof CompileError ? error.diagnostics : undefined }
    }
  }, [editor, variables])

  const render = (isMobile = false) => (
    <div className={cn("flex h-full min-h-0 flex-col overflow-hidden", contentOnly ? "bg-muted dark:bg-card" : "bg-background")}>
      {!contentOnly && <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-4 py-2.5"><div className="flex items-center gap-2"><CursorIcon weight="fill" className="size-4 text-primary" /><span className="text-xs font-semibold">AI Agent</span><span className="text-[10px] text-muted-foreground">{status === "thinking" ? "Thinking…" : status === "compiling" ? "Compiling…" : ""}</span></div><Button variant="ghost" size="icon-xs" onClick={() => isMobile ? onMobileOpenChange?.(false) : onOpenChange(false)} aria-label="Close AI agent"><XIcon className="size-3.5" /></Button></div>}
      <AgentChat
        content={editor.children as Value}
        title={title}
        publishing={publishing}
        onOperation={applyOperation}
        onTitleChange={setTitle}
        onPublishingChange={setPublishing}
        onStatusChange={setStatus}
        onComplete={(nextTitle, nextPublishing) => compile(nextTitle, nextPublishing)}
        draftId={draftId}
        embedded
        active={isMobile ? Boolean(mobileOpen) : open}
        hideTrigger
      />
    </div>
  )

  if (contentOnly) return render(Boolean(mobileOpen))
  return <>
    <aside aria-label="AI Document Agent" className={cn("hidden shrink-0 overflow-hidden border-l border-border/60 md:flex", open ? "w-96" : "w-0 pointer-events-none", className)}>{open && render()}</aside>
    {onMobileOpenChange && <Sheet open={Boolean(mobileOpen)} onOpenChange={onMobileOpenChange}><SheetContent side="right" showCloseButton={false} className="w-[min(24rem,calc(100vw-1rem))] p-0"><SheetHeader className="sr-only"><SheetTitle>AI Document Agent</SheetTitle></SheetHeader>{mobileOpen && render(true)}</SheetContent></Sheet>}
  </>
}

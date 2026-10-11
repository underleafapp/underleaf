"use client"

import * as React from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { ArrowLeftIcon, ClockCounterClockwiseIcon, PlusIcon, XIcon } from "@phosphor-icons/react"
import { AgentChat, type PlateAgentOperation } from "@/components/agent-chat"
import { ChatHistoryPanel } from "@/components/chat-history-panel"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useDocumentStore } from "@/editor/document/store"
import { CONTENT_SCHEMA, VARIABLE_SCHEMA, type PublishingSettings, type VariableDefinition } from "@/editor/document/schema"
import { migrateDocumentContent, stripEditorGeneratedTrailingParagraph } from "@/editor/document/migration"
import { computeDocumentDigest } from "@/lib/document-digest"
import { cn } from "@/lib/utils"
import { useQueryClient } from "@tanstack/react-query"
import { compilePlateToPdf } from "@/editor/export/typst/compile"
import { CompileError } from "@/lib/compile-errors"

export interface ChatSidebarProps {
  editor: PlateEditor
  saveNow?: () => Promise<void>
  saveBarrier?: () => Promise<{ success: boolean; version: number }>
  open: boolean
  onOpenChange: (open: boolean) => void
  mobileOpen?: boolean
  onMobileOpenChange?: (open: boolean) => void
  viewMode?: "editor" | "split" | "pdf"
  contentOnly?: boolean
  className?: string
  sessionId?: string | null
  onSessionIdChange?: (sessionId: string | null) => void
  initialPrompt?: { id: string; blockIds: string[] } | null
  onClose?: () => void
}

export function ChatSidebar({ editor, saveNow, saveBarrier, open, onOpenChange, mobileOpen, onMobileOpenChange, contentOnly = false, className, sessionId: requestedSessionId, onSessionIdChange: onRequestedSessionIdChange, initialPrompt, onClose }: ChatSidebarProps) {
  const queryClient = useQueryClient()
  const title = useDocumentStore((state) => state.title)
  const setTitle = useDocumentStore((state) => state.setTitle)
  const publishing = useDocumentStore((state) => state.publishing)
  const setPublishing = useDocumentStore((state) => state.setPublishing)
  const setVariables = useDocumentStore((state) => state.setVariables)
  const draftId = useDocumentStore((state) => state.id)
  const variables = useDocumentStore((state) => state.variables)
  const contentRevision = useDocumentStore((state) => state.globalRevision)
  const cloudVersion = useDocumentStore((state) => state.cloudVersion)
  const [sessionId, setSessionId] = React.useState<string | null>(requestedSessionId ?? null)
  const [historyOpen, setHistoryOpen] = React.useState(false)

  React.useEffect(() => {
    if (requestedSessionId === undefined) return
    setSessionId(requestedSessionId)
  }, [requestedSessionId])

  const handleSessionIdChange = React.useCallback((nextSessionId: string | null) => {
    setSessionId(nextSessionId)
    onRequestedSessionIdChange?.(nextSessionId)
    void queryClient.invalidateQueries({ queryKey: ["chat-sessions"] })
  }, [onRequestedSessionIdChange, queryClient])

  const handleAgentStatusChange = React.useCallback((nextStatus: "idle" | "thinking" | "waiting" | "compiling") => {
    if (nextStatus === "idle" || nextStatus === "waiting") {
      void queryClient.invalidateQueries({ queryKey: ["chat-sessions"] })
    }
  }, [queryClient])

  const handleNewChat = React.useCallback(() => {
    setHistoryOpen(false)
    handleSessionIdChange(null)
  }, [handleSessionIdChange])

  const handleSelectHistory = React.useCallback((nextSessionId: string) => {
    setHistoryOpen(false)
    handleSessionIdChange(nextSessionId)
  }, [handleSessionIdChange])

  const applyOperation = React.useCallback((operation: PlateAgentOperation) => {
    const topLevel = editor.children as Value
    const nodeId = (node: unknown) => typeof node === "object" && node !== null && typeof (node as { id?: unknown }).id === "string"
      ? (node as { id: string }).id
      : undefined
    const indexOf = (id?: string) => id ? topLevel.findIndex((node) => nodeId(node) === id) : -1

    editor.tf.withoutNormalizing(() => {
      switch (operation.type) {
        case "insertNodes": {
          const rawNodes = Array.isArray(operation.nodes) ? operation.nodes : []
          const nodes = migrateDocumentContent(rawNodes)
          const target = operation.beforeId ?? operation.afterId
          const targetIndex = indexOf(target)
          const insertAt = targetIndex < 0 ? topLevel.length : targetIndex + (operation.afterId ? 1 : 0)
          if (nodes.length) editor.tf.insertNodes(nodes as Value, { at: [insertAt], select: false })
          break
        }
        case "replaceNode": {
          const index = indexOf(operation.nodeId)
          if (index >= 0 && operation.node) {
            const [node] = migrateDocumentContent([operation.node])
            if (node) {
              editor.tf.removeNodes({ at: [index] })
              editor.tf.insertNodes(node as Value[number], { at: [index], select: false })
            }
          }
          break
        }
        case "removeNodes": {
          const indices = (operation.nodeIds ?? []).map((id: string) => indexOf(id)).filter((index: number) => index >= 0).sort((a: number, b: number) => b - a)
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
        case "selectTemplate": {
          const isEmpty = topLevel.length === 0 || (
            topLevel.length === 1 &&
            (topLevel[0].type === "p" || topLevel[0].type === "paragraph") &&
            Array.isArray(topLevel[0].children) &&
            (topLevel[0].children.length === 0 || (topLevel[0].children.length === 1 && (topLevel[0].children[0] as { text?: unknown })?.text === ""))
          )
          if (!isEmpty) break
          const nodes = Array.isArray(operation.nodes) ? operation.nodes : []
          if (nodes.length) {
            if (topLevel.length > 0) {
              editor.tf.removeNodes({ at: [0] })
            }
            editor.tf.insertNodes(nodes as Value, { at: [0], select: false })
          }
          if (operation.publishing) setPublishing(operation.publishing)
          break
        }
        case "setTitle":
          if (typeof operation.title === "string") setTitle(operation.title)
          break
        case "setPublishing":
          if (operation.publishing) setPublishing((previous) => ({ ...previous, ...operation.publishing }))
          break
        case "setVariables":
          if (operation.variables) {
            const parsedVariables = VARIABLE_SCHEMA.array().safeParse(operation.variables)
            if (parsedVariables.success) setVariables(parsedVariables.data)
          }
          break
      }
    })
    if (["insertNodes", "replaceNode", "removeNodes", "moveNodes"].includes(operation.type ?? "")) useDocumentStore.getState().touchContent()
    const state = useDocumentStore.getState()
    return {
      content: editor.children as Value,
      title: state.title,
      publishing: state.publishing,
      variables: state.variables,
    }
  }, [editor, setPublishing, setTitle, setVariables])

  const applySnapshot = React.useCallback((snapshot: { content: Value; title: string; publishing: PublishingSettings; variables: VariableDefinition[] }) => {
    // The agent payload is validated before this callback, but applying it
    // still crosses the same migration boundary as applyAgentSnapshot. Digest
    // and insert the canonical content so a legacy media caption cannot look
    // different during reconciliation and then overwrite the editor with its
    // pre-migration shape.
    const normalizedContent = migrateDocumentContent(snapshot.content)
    if (!CONTENT_SCHEMA.safeParse(normalizedContent).success || !snapshot.variables.every((variable) => VARIABLE_SCHEMA.safeParse(variable).success)) return
    const normalizedSnapshot = { ...snapshot, content: normalizedContent }
    const comparableCurrentContent = stripEditorGeneratedTrailingParagraph(editor.children as Value, normalizedContent)
    const currentDigest = computeDocumentDigest({ content: comparableCurrentContent, title: useDocumentStore.getState().title, publishing: useDocumentStore.getState().publishing, variables: useDocumentStore.getState().variables })
    const nextDigest = computeDocumentDigest(normalizedSnapshot)
    if (currentDigest === nextDigest) return { content: editor.children as Value, title: useDocumentStore.getState().title, publishing: useDocumentStore.getState().publishing, variables: useDocumentStore.getState().variables }
    useDocumentStore.setState({ isApplyingRemote: true })
    try {
      editor.tf.withoutNormalizing(() => {
        for (let index = editor.children.length - 1; index >= 0; index -= 1) editor.tf.removeNodes({ at: [index] })
        if (normalizedContent.length) editor.tf.insertNodes(normalizedContent, { at: [0], select: false })
      })
      setTitle(normalizedSnapshot.title)
      setPublishing(normalizedSnapshot.publishing)
      setVariables(normalizedSnapshot.variables)
      useDocumentStore.getState().touchContent()
    } finally {
      queueMicrotask(() => useDocumentStore.setState({ isApplyingRemote: false }))
    }
    const state = useDocumentStore.getState()
    return { content: editor.children as Value, title: state.title, publishing: state.publishing, variables: state.variables }
  }, [editor, setPublishing, setTitle, setVariables])

  const compile = React.useCallback(async (nextTitle: string, nextPublishing: PublishingSettings, nextContent?: Value, nextVariables?: VariableDefinition[]) => {
    try {
      const compileContent = nextContent ?? (editor.children as Value)
      const compileVariables = nextVariables ?? useDocumentStore.getState().variables
      const result = await compilePlateToPdf(compileContent, { title: nextTitle, publishing: nextPublishing, variables: compileVariables })
      return { success: true, sourceMap: result.sourceMap, diagnostics: result.diagnostics }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Compilation failed", sourceMap: error instanceof CompileError ? error.sourceMap : undefined, diagnostics: error instanceof CompileError ? error.diagnostics : undefined }
    }
  }, [editor])

  const render = (isMobile = false) => (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-background dark:bg-sidebar">
      <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex items-center justify-between px-4">
        {historyOpen ? (
          <Button type="button" variant="ghost" size="icon-sm" className="pointer-events-auto rounded-full bg-muted/80 shadow-sm backdrop-blur-md dark:bg-neutral-800/80" onClick={() => setHistoryOpen(false)} aria-label="Back to chat" title="Back to chat">
            <ArrowLeftIcon className="size-3.5" />
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="icon-sm" className="pointer-events-auto rounded-full bg-muted/80 shadow-sm backdrop-blur-md dark:bg-neutral-800/80" onClick={() => setHistoryOpen(true)} aria-label="Chat history" title="Chat history">
            <ClockCounterClockwiseIcon className="size-3.5" />
          </Button>
        )}
        <div className="pointer-events-auto flex items-center gap-1">
          <Button type="button" variant="ghost" size="sm" className="rounded-full bg-muted/80 shadow-sm backdrop-blur-md dark:bg-neutral-800/80" onClick={handleNewChat} aria-label="New chat" title="New chat">
            <PlusIcon className="size-3.5" />
            <span>New chat</span>
          </Button>
          {(!contentOnly || onClose) && (
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full bg-muted/80 shadow-sm backdrop-blur-md dark:bg-neutral-800/80" onClick={() => onClose ? onClose() : isMobile ? onMobileOpenChange?.(false) : onOpenChange(false)} aria-label={onClose ? "Close Ask agent popup" : "Close AI agent"} title={onClose ? "Close popup" : "Close AI agent"}>
              <XIcon className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className={cn("min-h-0 min-w-0 w-full flex-1 pt-12", historyOpen ? "hidden" : "flex")}>
        <AgentChat
          editor={editor}
          saveNow={saveNow}
          saveBarrier={saveBarrier}
          sessionId={sessionId}
          onSessionIdChange={handleSessionIdChange}
          content={editor.children as Value}
          title={title}
          publishing={publishing}
          variables={variables}
          onOperation={applyOperation}
          onStateSnapshot={applySnapshot}
          onTitleChange={setTitle}
          onPublishingChange={setPublishing}
          onVariablesChange={setVariables}
          documentRevision={contentRevision}
          documentCloudVersion={cloudVersion}
          onStatusChange={handleAgentStatusChange}
          onComplete={(nextTitle, nextPublishing, nextContent, nextVariables) => compile(nextTitle, nextPublishing, nextContent, nextVariables)}
          draftId={draftId}
          initialPrompt={initialPrompt}
          embedded
          active={isMobile ? Boolean(mobileOpen) : open}
          hideTrigger
        />
      </div>
      <div className={cn("min-h-0 min-w-0 w-full flex-1 pt-12", historyOpen ? "flex" : "hidden")}>
        <ChatHistoryPanel
          draftId={draftId}
          activeSessionId={sessionId}
          onSelectSession={handleSelectHistory}
        />
      </div>
    </div>
  )

  if (contentOnly) return (
    <div className={cn("flex h-full w-full min-h-0 flex-col overflow-hidden bg-transparent", className)}>
      {render()}
    </div>
  )
  return <>
    <aside aria-label="AI Document Agent" className={cn("hidden shrink-0 overflow-hidden md:flex", open ? "w-96" : "w-0 pointer-events-none", className)}>
      {open && <div className="flex h-full w-full flex-col py-3 px-2">{render()}</div>}
    </aside>
    {onMobileOpenChange && <Sheet open={Boolean(mobileOpen)} onOpenChange={onMobileOpenChange}><SheetContent side="right" showCloseButton={false} className="w-[min(24rem,calc(100vw-1rem))] p-0 bg-background dark:bg-sidebar"><SheetHeader className="sr-only"><SheetTitle>AI Document Agent</SheetTitle></SheetHeader>{mobileOpen && render(true)}</SheetContent></Sheet>}
  </>
}

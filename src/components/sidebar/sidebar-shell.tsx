import { useCallback, useState } from "react"
import type { DragEvent, ReactNode, RefObject } from "react"
import { cn } from "@/lib/utils"
import { SidebarDocumentTree } from "./sidebar-document-tree"
import { SidebarProjectControls } from "./sidebar-project-controls"
import { SidebarAccountFooter } from "./sidebar-account-footer"
import { SidebarResizer } from "./sidebar-resizer"
import type { SidebarShellActions, SidebarViewModel } from "./sidebar-view-model"

export interface SidebarShellProps {
  viewModel: SidebarViewModel
  actions: SidebarShellActions
  fileInputRef: RefObject<HTMLInputElement | null>
  importAccept: string
  onWidthChange?: (width: number) => void
  className?: string
  children?: ReactNode
  overlays?: ReactNode
}

export function SidebarShell({
  viewModel,
  actions,
  fileInputRef,
  importAccept,
  onWidthChange,
  className,
  children,
  overlays,
}: SidebarShellProps) {
  const [isDragOver, setIsDragOver] = useState(false)

  const handleDragOver = useCallback((event: DragEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((event: DragEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setIsDragOver(false)
  }, [])

  const handleDrop = useCallback((event: DragEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setIsDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file) actions.onImportFile(file)
  }, [actions])

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "relative flex flex-col h-full overflow-hidden select-none",
        isDragOver && "ring-2 ring-primary ring-inset bg-primary/5",
        className,
      )}
    >
      <SidebarProjectControls
        contentOnly={viewModel.contentOnly}
        searchQuery={viewModel.searchQuery}
        importAccept={importAccept}
        fileInputRef={fileInputRef}
        onSearchChange={actions.onSearchChange}
        onCreateNewDraft={actions.onCreateNewDraft}
        onImportFile={actions.onImportFile}
        onNavigate={actions.onNavigate}
        onClose={actions.onClose}
        onToggleCollapse={actions.onToggleCollapse}
        isActive={actions.isActive}
      />
      <SidebarDocumentTree
        hasQuery={viewModel.hasQuery}
        matchingDrafts={viewModel.matchingDrafts}
        matchingGuides={viewModel.matchingGuides}
        pinnedDrafts={viewModel.pinnedDrafts}
        recentDrafts={viewModel.recentDrafts}
        pinnedIdSet={viewModel.pinnedIdSet}
        currentDraftId={viewModel.currentDraftId}
        activeChatId={viewModel.activeChatId}
        chatSessionsByDraftId={viewModel.chatSessionsByDraftId}
        expandedDocumentIds={viewModel.expandedDocumentIds}
        onOpenDraft={actions.onOpenDraft}
        onOpenGuide={actions.onOpenGuide}
        onTogglePin={actions.onTogglePin}
        onRename={actions.onRename}
        onDuplicate={actions.onDuplicate}
        onDelete={actions.onDelete}
        onToggleExpanded={actions.onToggleExpanded}
        onOpenChat={actions.onOpenChat}
        onNewChat={actions.onNewChat}
        onCreateNewDraft={actions.onCreateNewDraft}
      >
        {children}
      </SidebarDocumentTree>
      <SidebarAccountFooter
        onImport={actions.onImport}
        onOpenTemplates={actions.onOpenTemplates}
        onClose={actions.onClose}
        isActive={actions.isActive}
      />
      {overlays}
      {!viewModel.contentOnly && onWidthChange && <SidebarResizer onWidthChange={onWidthChange} />}
    </div>
  )
}

import { FileTextIcon, PlusIcon, QuestionIcon } from "@phosphor-icons/react"
import { SidebarSection } from "./sidebar-section"
import { SidebarDocItem, getDocIconColor } from "./sidebar-doc-item"
import { cn } from "@/lib/utils"
import type { DraftMeta } from "@/editor/document/repository"
import type { SessionListItem } from "@/types/session"
import type { ReactNode } from "react"

export interface SidebarDocumentTreeProps {
  hasQuery: boolean
  matchingDrafts: DraftMeta[]
  matchingGuides: Array<{ slug: string; title: string; description: string }>
  pinnedDrafts: DraftMeta[]
  recentDrafts: DraftMeta[]
  pinnedIdSet: ReadonlySet<string>
  currentDraftId: string | null
  activeChatId: string | null
  chatSessionsByDraftId: ReadonlyMap<string, SessionListItem[]>
  expandedDocumentIds: ReadonlySet<string>
  children?: ReactNode
  onOpenDraft: (id: string) => void
  onOpenGuide: (slug: string) => void
  onTogglePin: (id: string, event: React.MouseEvent) => void
  onRename: (draft: DraftMeta) => void
  onDuplicate: (draft: DraftMeta) => void
  onDelete: (draft: DraftMeta) => void
  onToggleExpanded: (id: string) => void
  onOpenChat: (draftId: string, sessionId: string) => void
  onNewChat: (draftId: string) => void
  onCreateNewDraft: () => void
}

export function SidebarDocumentTree({
  hasQuery,
  matchingDrafts,
  matchingGuides,
  pinnedDrafts,
  recentDrafts,
  pinnedIdSet,
  currentDraftId,
  activeChatId,
  chatSessionsByDraftId,
  expandedDocumentIds,
  children,
  onOpenDraft,
  onOpenGuide,
  onTogglePin,
  onRename,
  onDuplicate,
  onDelete,
  onToggleExpanded,
  onOpenChat,
  onNewChat,
  onCreateNewDraft,
}: SidebarDocumentTreeProps) {
  const renderDocument = (draft: DraftMeta, index: number, pinned: boolean) => (
    <SidebarDocItem
      key={draft.id}
      doc={draft}
      colorIndex={index}
      isSelected={currentDraftId === draft.id}
      isPinned={pinned}
      onSelect={() => onOpenDraft(draft.id)}
      onTogglePin={(event) => onTogglePin(draft.id, event)}
      onRename={() => onRename(draft)}
      onDuplicate={() => onDuplicate(draft)}
      onDelete={() => onDelete(draft)}
      chats={chatSessionsByDraftId.get(draft.id) ?? []}
      activeChatId={activeChatId}
      isExpanded={expandedDocumentIds.has(draft.id)}
      onToggleExpand={() => onToggleExpanded(draft.id)}
      onSelectChat={(chatId) => onOpenChat(draft.id, chatId)}
      onNewChat={() => onNewChat(draft.id)}
    />
  )

  return (
    <div className="flex-1 overflow-y-auto space-y-2 px-3 pt-1">
      {hasQuery && (matchingDrafts.length > 0 || matchingGuides.length > 0) ? (
        <div className="py-1 space-y-3">
          {matchingDrafts.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground mb-1.5 px-1">Documents</p>
              <div className="space-y-0.5">
                {matchingDrafts.map((draft, index) => (
                  <button
                    type="button"
                    key={draft.id}
                    onClick={() => onOpenDraft(draft.id)}
                    className={cn(
                      "flex w-full items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors group cursor-pointer mac-sb-row",
                      currentDraftId === draft.id
                        ? "bg-neutral-200/70 dark:bg-neutral-800/80 font-medium text-foreground mac-sb-row-active"
                        : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-foreground/80",
                    )}
                  >
                    <FileTextIcon
                      weight={currentDraftId === draft.id ? "fill" : "regular"}
                      className={cn("size-3.5 shrink-0 mac-sb-icon", getDocIconColor(index, draft.id))}
                    />
                    <span className="truncate flex-1">{draft.title || "Untitled"}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {matchingGuides.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground mb-1.5 px-1">Guides</p>
              <div className="space-y-0.5">
                {matchingGuides.map((guide) => (
                  <button
                    type="button"
                    key={guide.slug}
                    onClick={() => onOpenGuide(guide.slug)}
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors cursor-pointer mac-sb-row text-foreground/80"
                  >
                    <QuestionIcon className="size-3.5 shrink-0 text-muted-foreground mac-sb-icon" />
                    <span className="truncate flex-1">{guide.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {pinnedDrafts.length > 0 && (
            <SidebarSection id="favorites" title="Starred" defaultOpen>
              {pinnedDrafts.map((draft, index) => renderDocument(draft, index, true))}
            </SidebarSection>
          )}
          {recentDrafts.length > 0 && (
            <SidebarSection
              id="recents"
              title="Recents"
              defaultOpen
              action={
                <button
                  type="button"
                  onClick={onCreateNewDraft}
                  title="Create new document"
                  aria-label="Create new document"
                  className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <PlusIcon className="size-3" weight="bold" />
                </button>
              }
            >
              {recentDrafts.slice(0, 5).map((draft, index) => renderDocument(draft, index, pinnedIdSet.has(draft.id)))}
            </SidebarSection>
          )}
          {children}
        </>
      )}
    </div>
  )
}

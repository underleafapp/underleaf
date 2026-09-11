import type { DraftMeta } from "@/editor/document/repository"
import type { SessionListItem } from "@/types/session"
import type { MouseEvent } from "react"

export interface SidebarGuide {
  slug: string
  title: string
  description: string
}

/**
 * The complete render input for the sidebar shell.
 *
 * Draft/session data is selected before it crosses this boundary so the shell
 * and its presentational children do not know about query keys or storage.
 */
export interface SidebarViewModel {
  contentOnly: boolean
  searchQuery: string
  hasQuery: boolean
  matchingDrafts: DraftMeta[]
  matchingGuides: SidebarGuide[]
  pinnedDrafts: DraftMeta[]
  recentDrafts: DraftMeta[]
  pinnedIdSet: ReadonlySet<string>
  currentDraftId: string | null
  activeChatId: string | null
  chatSessionsByDraftId: ReadonlyMap<string, SessionListItem[]>
  expandedDocumentIds: ReadonlySet<string>
}

export interface SidebarShellActions {
  onSearchChange: (value: string) => void
  onCreateNewDraft: () => void
  onImportFile: (file: File) => void
  onImport: () => void
  onNavigate: (to: "/home" | "/trash") => void
  onClose?: () => void
  onToggleCollapse?: () => void
  isActive: (to: string) => boolean
  onOpenDraft: (id: string) => void
  onOpenGuide: (slug: string) => void
  onTogglePin: (id: string, event: MouseEvent) => void
  onRename: (draft: DraftMeta) => void
  onDuplicate: (draft: DraftMeta) => void
  onDelete: (draft: DraftMeta) => void
  onToggleExpanded: (id: string) => void
  onOpenChat: (draftId: string, sessionId: string) => void
  onNewChat: (draftId: string) => void
  onOpenTemplates: () => void
}

export interface SidebarViewModelInput extends Omit<SidebarViewModel, "hasQuery"> {
  searchQuery: string
}

export function createSidebarViewModel(input: SidebarViewModelInput): SidebarViewModel {
  return {
    ...input,
    hasQuery: input.searchQuery.trim().length > 0,
  }
}

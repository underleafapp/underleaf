"use client"

import { useState, type ReactNode } from "react"
import { ArrowsLeftRightIcon, CursorIcon, FilePdfIcon, PencilSimpleIcon, PlusIcon, SidebarSimpleIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { SidebarResizer } from "@/components/sidebar/sidebar-resizer"
import { DEFAULT_WORKSPACE_WIDTH, MIN_WORKSPACE_WIDTH, MAX_WORKSPACE_WIDTH } from "@/lib/sidebar-storage"
import type { WorkspacePanel, WorkspaceView } from "@/lib/editor-ui-store"
import { cn } from "@/lib/utils"

export const WORKSPACE_VIEWS = [
  { view: "agent", label: "AI Agent", icon: CursorIcon, shortcut: "⌘J" },
  { view: "editor", label: "Editor", icon: PencilSimpleIcon, shortcut: "⌘⇧E" },
  { view: "preview", label: "PDF Preview", icon: FilePdfIcon, shortcut: "⌘⇧P" },
  { view: "diff", label: "Diff", icon: ArrowsLeftRightIcon, shortcut: undefined },
] as const

export function getWorkspaceView(view: WorkspaceView) {
  return WORKSPACE_VIEWS.find((item) => item.view === view) ?? {
    view,
    label: typeof view === "string" && view ? view.charAt(0).toUpperCase() + view.slice(1) : "Workspace",
    icon: PencilSimpleIcon,
    shortcut: undefined,
  }
}

/**
 * Calculates available views for a panel:
 * 1. A panel cannot have duplicate tabs of the same view.
 * 2. If the AI Agent panel is currently open in another panel, it cannot be opened in this panel.
 * 3. Other tool views (Editor, Preview, Diff) remain available and move between panels on selection.
 */
export function getAvailableViewsForPanel(
  currentPanelId: string,
  allPanels: WorkspacePanel[],
): readonly (typeof WORKSPACE_VIEWS)[number][] {
  const otherPanels = allPanels.filter((p) => p.id !== currentPanelId)
  const currentPanel = allPanels.find((p) => p.id === currentPanelId)
  const currentTabs = new Set(currentPanel?.tabs ?? [])
  const otherHasAgent = otherPanels.some((p) => p.tabs.includes("agent"))

  return WORKSPACE_VIEWS.filter((item) => {
    // Cannot add a view that is already open as a tab in this panel
    if (currentTabs.has(item.view)) return false

    // "so if one panel has agent panel agent panel won't be an option in their empty states"
    if (item.view === "agent" && otherHasAgent) return false

    return true
  })
}

export interface WorkspacePanelViewProps {
  panel: WorkspacePanel
  allPanels?: WorkspacePanel[]
  onAddTab: (panelId: string, view: WorkspaceView) => void
  onRemoveTab: (panelId: string, view: WorkspaceView) => void
  onActiveTabChange: (panelId: string, view: WorkspaceView) => void
  renderView: (view: WorkspaceView, context: { panelId: string; active: boolean }) => ReactNode
  onCollapse?: () => void
  sidebar?: boolean
  className?: string
}

export function WorkspacePanelView({
  panel,
  allPanels,
  onAddTab,
  onRemoveTab,
  onActiveTabChange,
  renderView,
  onCollapse,
  sidebar,
  className,
}: WorkspacePanelViewProps) {
  const [launcherOpen, setLauncherOpen] = useState(false)
  const activeDefinition = getWorkspaceView(panel.activeTab)
  const availableViews = allPanels
    ? getAvailableViewsForPanel(panel.id, allPanels)
    : WORKSPACE_VIEWS.filter((item) => !panel.tabs.includes(item.view))
  const canAddTab = availableViews.length > 0

  return (
    <section
      aria-label={`${panel.activeTab === "preview" ? "Preview" : activeDefinition.label} panel`}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden", sidebar ? "bg-transparent" : "bg-background", className)}
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-border/40 bg-transparent px-2.5 sm:px-3">
        <div role="tablist" aria-label="Workspace tabs" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {panel.tabs.map((view) => {
            const definition = getWorkspaceView(view)
            const Icon = definition.icon
            const active = view === panel.activeTab
            return (
              <div
                key={view}
                className={cn(
                  "group flex h-7 shrink-0 items-center gap-1 rounded-md px-1 text-xs transition-colors",
                  active
                    ? "bg-muted text-foreground shadow-xs dark:bg-muted/80"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
              >
                <button
                  id={`workspace-${panel.id}-tab-${view}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`workspace-${panel.id}-panel-${view}`}
                  onClick={() => {
                    onActiveTabChange(panel.id, view)
                    setLauncherOpen(false)
                  }}
                  className="inline-flex h-full items-center gap-1.5 px-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer"
                >
                  <Icon weight={active ? "fill" : "regular"} className="size-3.5" />
                  {definition.label}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveTab(panel.id, view)}
                  aria-label={`Close ${definition.label}`}
                  title={`Close ${definition.label}`}
                  className="mr-1 inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity hover:bg-background/80 hover:text-foreground group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer"
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            )
          })}
          {canAddTab && (
            <button
              type="button"
              onClick={() => setLauncherOpen((current) => !current)}
              aria-label="Open new tool tab"
              title="New tab"
              className={cn(
                "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer",
                launcherOpen && "bg-muted text-foreground",
              )}
            >
              <PlusIcon className="size-3.5" />
            </button>
          )}
        </div>

        {onCollapse && (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onCollapse}
            title="Hide panel"
            aria-label="Toggle workspace sidebar"
            className="size-7 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <SidebarSimpleIcon className="size-4 -scale-x-100" />
          </Button>
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {panel.tabs.length === 0 ? (
          <EmptyWorkspace
            availableViews={availableViews}
            onAdd={(view) => {
              onAddTab(panel.id, view)
              setLauncherOpen(false)
            }}
          />
        ) : launcherOpen && canAddTab ? (
          <EmptyWorkspace
            availableViews={availableViews}
            onAdd={(view) => {
              onAddTab(panel.id, view)
              setLauncherOpen(false)
            }}
          />
        ) : (
          panel.tabs.map((view) => {
            const active = panel.activeTab === view
            return (
              <div
                key={view}
                id={`workspace-${panel.id}-panel-${view}`}
                role="tabpanel"
                aria-labelledby={`workspace-${panel.id}-tab-${view}`}
                hidden={!active}
                className={cn("absolute inset-0", !active && "pointer-events-none invisible")}
              >
                {renderView(view, { panelId: panel.id, active })}
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}

export function EmptyWorkspace({
  onAdd,
  availableViews = WORKSPACE_VIEWS,
}: {
  onAdd: (view: WorkspaceView) => void
  availableViews?: readonly (typeof WORKSPACE_VIEWS)[number][]
}) {
  if (availableViews.length === 0) {
    return (
      <div className="flex h-full w-full min-h-0 items-center justify-center bg-background px-6 text-center">
        <p className="text-sm text-muted-foreground">All views are currently open in the workspace.</p>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full min-h-0 items-center justify-center bg-background px-6">
      <div className="flex w-full max-w-sm flex-col gap-2">
        {availableViews.map(({ view, label, icon: Icon, shortcut }) => (
          <Button
            key={view}
            variant="secondary"
            size="lg"
            aria-label={label}
            className="h-12 w-full justify-between rounded-md px-4 cursor-pointer"
            onClick={() => onAdd(view)}
          >
            <span className="flex items-center gap-3">
              <Icon className="size-4" />
              {label}
            </span>
            {shortcut && <kbd className="font-mono text-[11px] text-muted-foreground">{shortcut}</kbd>}
          </Button>
        ))}
      </div>
    </div>
  )
}

export interface DocumentWorkspaceProps {
  panels: WorkspacePanel[]
  onAddPanel?: (view: WorkspaceView) => void
  onAddTab: (panelId: string, view: WorkspaceView) => void
  onRemoveTab: (panelId: string, view: WorkspaceView) => void
  onActiveTabChange: (panelId: string, view: WorkspaceView) => void
  open: boolean
  onClose: () => void
  renderView: (view: WorkspaceView, context: { panelId: string; active: boolean }) => ReactNode
  width?: number
  onWidthChange?: (width: number) => void
}

/**
 * Secondary right workspace panel container.
 */
export function DocumentWorkspace({
  panels,
  onAddTab,
  onRemoveTab,
  onActiveTabChange,
  open,
  onClose,
  renderView,
  width,
  onWidthChange,
}: DocumentWorkspaceProps) {
  const rightPanel =
    panels.find((panel) => panel.id === "right-sidebar") ?? {
      id: "right-sidebar",
      tabs: ["editor", "preview"] as WorkspaceView[],
      activeTab: "editor" as WorkspaceView,
    }

  if (!open || !rightPanel) return null

  return (
    <aside
      style={width ? { width: `${width}px` } : undefined}
      className={cn(
        "relative flex min-h-0 w-full shrink-0 flex-col bg-[#F5F5F5] dark:bg-background max-md:!w-full border-l border-border/40",
        !width && "md:w-[min(32rem,42vw)]",
      )}
      aria-label="Workspace sidebar"
      data-slot="document-workspace"
    >
      {onWidthChange && (
        <SidebarResizer
          side="left"
          onWidthChange={onWidthChange}
          minWidth={MIN_WORKSPACE_WIDTH}
          maxWidth={() => (typeof window !== "undefined" ? Math.max(MIN_WORKSPACE_WIDTH, window.innerWidth - 360) : MAX_WORKSPACE_WIDTH)}
          defaultWidth={DEFAULT_WORKSPACE_WIDTH}
          ariaLabel="Resize workspace panel"
          className="hidden md:flex"
        />
      )}
      <WorkspacePanelView
        panel={rightPanel}
        allPanels={panels}
        onAddTab={onAddTab}
        onRemoveTab={onRemoveTab}
        onActiveTabChange={onActiveTabChange}
        renderView={renderView}
        onCollapse={onClose}
        sidebar
      />
    </aside>
  )
}

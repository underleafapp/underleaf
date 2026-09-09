"use client"

import { useState, type ReactNode } from "react"
import { ArrowsLeftRightIcon, FilePdfIcon, PencilSimpleIcon, PlusIcon, SidebarSimpleIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { SidebarResizer } from "@/components/sidebar/sidebar-resizer"
import { DEFAULT_WORKSPACE_WIDTH, MIN_WORKSPACE_WIDTH, MAX_WORKSPACE_WIDTH } from "@/lib/sidebar-storage"
import type { WorkspacePanel, WorkspaceView } from "@/lib/editor-ui-store"
import { cn } from "@/lib/utils"

const WORKSPACE_VIEWS = [
  { view: "editor", label: "Editor", icon: PencilSimpleIcon },
  { view: "preview", label: "PDF Preview", icon: FilePdfIcon },
  { view: "diff", label: "Diff", icon: ArrowsLeftRightIcon },
] as const

function getWorkspaceView(view: WorkspaceView) {
  return WORKSPACE_VIEWS.find((item) => item.view === view) ?? {
    view: view as (typeof WORKSPACE_VIEWS)[number]["view"],
    label: typeof view === "string" && view ? view.charAt(0).toUpperCase() + view.slice(1) : "Workspace",
    icon: PencilSimpleIcon,
  }
}

export interface DocumentWorkspaceProps {
  panels: WorkspacePanel[]
  onAddPanel: (view: Exclude<WorkspaceView, "agent">) => void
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
 * The agent is the main application surface. This is its optional, flat right
 * tool rail for document views that behave like browser tabs.
 */
export function DocumentWorkspace({
  panels,
  onAddPanel,
  onAddTab,
  onRemoveTab,
  onActiveTabChange,
  open,
  onClose,
  renderView,
  width,
  onWidthChange,
}: DocumentWorkspaceProps) {
  const [launcherOpen, setLauncherOpen] = useState(false)
  const toolPanels = panels
    .map((panel) => {
      const tabs = panel.tabs.filter((tab): tab is Exclude<WorkspaceView, "agent"> => tab === "editor" || tab === "preview" || tab === "diff")
      return { ...panel, tabs, activeTab: tabs.includes(panel.activeTab as Exclude<WorkspaceView, "agent">) ? panel.activeTab : tabs[0] }
    })
    .filter((panel) => panel.tabs.length > 0)

  if (!open) return null

  return (
    <aside
      style={width ? { width: `${width}px` } : undefined}
      className={cn(
        "relative flex min-h-0 w-full shrink-0 flex-col bg-muted/20 dark:bg-background md:border-l md:border-border/60 max-md:!w-full",
        !width && "md:w-[min(32rem,42vw)]"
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
      {toolPanels.length > 0 ? (
        toolPanels.map((panel) => (
          <WorkspacePanelView
            key={panel.id}
            panel={panel}
            onAddTab={onAddTab}
            onRemoveTab={onRemoveTab}
            onActiveTabChange={onActiveTabChange}
            renderView={renderView}
            launcherOpen={launcherOpen}
            onOpenLauncher={() => setLauncherOpen(true)}
            onCloseLauncher={() => setLauncherOpen(false)}
            onLaunchTool={(view) => {
              const existing = toolPanels.find((candidate) => candidate.tabs.includes(view))
              if (existing) {
                onActiveTabChange(existing.id, view)
              } else {
                onAddTab(panel.id, view)
              }
              setLauncherOpen(false)
            }}
            sidebar
          />
        ))
      ) : (
        <EmptyWorkspace onAdd={onAddPanel} />
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onClose}
        title="Hide workspace tools"
        aria-label="Toggle workspace sidebar"
        className="absolute right-2.5 sm:right-3.5 top-2.5 z-10 size-8 rounded-lg text-muted-foreground hover:bg-background/60 hover:text-foreground"
      >
        <SidebarSimpleIcon className="size-4 -scale-x-100" />
      </Button>
    </aside>
  )
}

function WorkspacePanelView({
  panel,
  onAddTab: _onAddTab,
  onRemoveTab,
  onActiveTabChange,
  renderView,
  sidebar,
  launcherOpen,
  onOpenLauncher,
  onCloseLauncher,
  onLaunchTool,
}: Pick<DocumentWorkspaceProps, "onAddTab" | "onRemoveTab" | "onActiveTabChange" | "renderView"> & {
  panel: WorkspacePanel
  sidebar?: boolean
  launcherOpen: boolean
  onOpenLauncher: () => void
  onCloseLauncher: () => void
  onLaunchTool: (view: Exclude<WorkspaceView, "agent">) => void
}) {
  const activeDefinition = getWorkspaceView(panel.activeTab)
  const availableViews = WORKSPACE_VIEWS.filter((item) => !panel.tabs.includes(item.view))
  const canAddTab = availableViews.length > 0

  return (
    <section
      aria-label={`${panel.activeTab === "preview" ? "Preview" : activeDefinition.label} panel`}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background", sidebar && "bg-transparent")}
    >
      <div className="flex h-13 shrink-0 items-center gap-1 bg-transparent px-2.5 sm:px-3.5 pr-12">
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
                    onCloseLauncher()
                  }}
                  className="inline-flex h-full items-center gap-1.5 px-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <Icon weight={active ? "fill" : "regular"} className="size-3.5" />
                  {definition.label}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveTab(panel.id, view)}
                  aria-label={`Close ${definition.label}`}
                  title={`Close ${definition.label}`}
                  className="mr-1 inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity hover:bg-background/80 hover:text-foreground group-hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            )
          })}
          {canAddTab && (
            <button
              type="button"
              onClick={onOpenLauncher}
              aria-label="Open new tool tab"
              title="New tab"
              className={cn(
                "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                launcherOpen && "bg-muted text-foreground",
              )}
            >
              <PlusIcon className="size-3.5" />
            </button>
          )}
        </div>

      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {launcherOpen && canAddTab ? (
          <EmptyWorkspace onAdd={onLaunchTool} availableViews={availableViews} />
        ) : panel.tabs.map((view) => {
          const active = panel.activeTab === view
          return (
            <div
              key={view}
              id={`workspace-${panel.id}-panel-${view}`}
              role="tabpanel"
              aria-labelledby={`workspace-${panel.id}-tab-${view}`}
              hidden={!active}
              className="absolute inset-0"
            >
              {renderView(view, { panelId: panel.id, active })}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function EmptyWorkspace({
  onAdd,
  availableViews = WORKSPACE_VIEWS,
}: {
  onAdd: (view: Exclude<WorkspaceView, "agent">) => void
  availableViews?: readonly (typeof WORKSPACE_VIEWS)[number][]
}) {
  return (
    <div className="flex h-full w-full min-h-0 items-center justify-center bg-background px-6">
      <div className="flex w-full max-w-sm flex-col gap-2">
        {availableViews.map(({ view, label, icon: Icon }) => (
          <Button key={view} variant="secondary" size="lg" aria-label={label} className="h-12 w-full justify-between rounded-md px-4" onClick={() => onAdd(view)}>
            <span className="flex items-center gap-3">
              <Icon className="size-4" />
              {label}
            </span>
            <kbd className="font-mono text-[11px] text-muted-foreground">{view === "editor" ? "⌘⇧E" : "⌘⇧P"}</kbd>
          </Button>
        ))}
      </div>
    </div>
  )
}

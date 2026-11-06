"use client"

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { FilePdfIcon, PencilSimpleIcon, PlusIcon, SidebarSimpleIcon, SquaresFourIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { SidebarResizer } from "@/components/sidebar/sidebar-resizer"
import { DEFAULT_LEFT_WORKSPACE_WIDTH, DEFAULT_WORKSPACE_WIDTH, MIN_WORKSPACE_WIDTH, MAX_WORKSPACE_WIDTH } from "@/lib/sidebar-storage"
import type { WorkspacePanel, WorkspaceView } from "@/lib/editor-ui-store"
import { cn } from "@/lib/utils"

export const WORKSPACE_VIEWS = [
  { view: "editor", label: "Editor", icon: PencilSimpleIcon, shortcut: "⌘⇧E" },
  { view: "preview", label: "PDF Preview", icon: FilePdfIcon, shortcut: "⌘⇧P" },
  { view: "blocks", label: "Blocks", icon: SquaresFourIcon, shortcut: "⌘⇧B" },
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
 * 2. A view that is already open in another panel cannot be opened in this panel.
 */
export function getAvailableViewsForPanel(
  currentPanelId: string,
  allPanels: WorkspacePanel[],
): readonly (typeof WORKSPACE_VIEWS)[number][] {
  const otherPanels = allPanels.filter((p) => p.id !== currentPanelId)
  const currentPanel = allPanels.find((p) => p.id === currentPanelId)
  const currentTabs = new Set(currentPanel?.tabs ?? [])
  const viewsOpenInOtherPanels = new Set(otherPanels.flatMap((panel) => panel.tabs))

  return WORKSPACE_VIEWS.filter((item) => {
    // Cannot add a view that is already open as a tab in this panel
    if (currentTabs.has(item.view)) return false

    // Do not offer a view that is already open elsewhere in the workspace.
    if (viewsOpenInOtherPanels.has(item.view)) return false

    return true
  })
}

/**
 * Calculates views that can be launched from an existing panel tab strip.
 * Unlike an empty state, this intentionally includes views from other panels
 * so selecting one can move it into the current panel.
 */
function getLauncherViewsForPanel(
  currentPanelId: string,
  allPanels: WorkspacePanel[],
): readonly (typeof WORKSPACE_VIEWS)[number][] {
  const currentPanel = allPanels.find((p) => p.id === currentPanelId)
  const currentTabs = new Set(currentPanel?.tabs ?? [])

  return WORKSPACE_VIEWS.filter((item) => !currentTabs.has(item.view))
}

export interface WorkspacePanelViewProps {
  panel: WorkspacePanel
  allPanels?: WorkspacePanel[]
  onAddTab: (panelId: string, view: WorkspaceView) => void
  onRemoveTab: (panelId: string, view: WorkspaceView) => void
  onActiveTabChange: (panelId: string, view: WorkspaceView) => void
  renderView: (view: WorkspaceView, context: { panelId: string; active: boolean }) => ReactNode
  onCollapse?: () => void
  collapseIconDirection?: "left" | "right"
  sidebar?: boolean
  /** Opts the panel into layout transitions (see lib/layout-transition). */
  transitionName?: string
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
  collapseIconDirection,
  sidebar: _sidebar,
  transitionName,
  className,
}: WorkspacePanelViewProps) {
  const [launcherOpen, setLauncherOpen] = useState(false)
  const tabListRef = useRef<HTMLDivElement>(null)
  const activeDefinition = getWorkspaceView(panel.activeTab)
  const availableViews = allPanels
    ? getAvailableViewsForPanel(panel.id, allPanels)
    : WORKSPACE_VIEWS.filter((item) => !panel.tabs.includes(item.view))
  const launcherViews = allPanels
    ? getLauncherViewsForPanel(panel.id, allPanels)
    : availableViews
  const canAddTab = (panel.tabs.length === 0 ? availableViews : launcherViews).length > 0

  return (
    <section
      aria-label={`${panel.activeTab === "preview" ? "Preview" : activeDefinition.label} panel`}
      data-vt={transitionName}
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col p-2 bg-transparent", className)}
    >
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-background dark:bg-sidebar">
        {/* Floating centered pill tabs */}
        {panel.tabs.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-2.5 z-20 flex items-center justify-center px-16">
            <div
              ref={tabListRef}
              role="tablist"
              aria-label="Workspace tabs"
              className="pointer-events-auto relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-muted/80 backdrop-blur-md dark:bg-neutral-800/80 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              <ActiveTabIndicator listRef={tabListRef} activeKey={panel.activeTab} layoutKey={panel.tabs.join("|")} />
              {panel.tabs.map((view) => {
                const definition = getWorkspaceView(view)
                const active = view === panel.activeTab
                return (
                  <div
                    key={view}
                    data-tab-key={view}
                    className={cn(
                      "group relative z-10 flex h-8 min-w-20 shrink-0 items-center justify-center rounded-full px-6 text-xs transition-colors duration-150",
                      active
                        ? "text-foreground font-medium"
                        : "text-muted-foreground hover:text-foreground",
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
                      className="flex h-full items-center justify-center font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer select-none text-center"
                    >
                      <span>{definition.label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onRemoveTab(panel.id, view)
                      }}
                      aria-label={`Close ${definition.label}`}
                      title={`Close ${definition.label}`}
                      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex size-4 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-foreground/15 hover:text-foreground group-hover:opacity-100 focus:opacity-100 focus:outline-none cursor-pointer"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Floating right buttons: Plus & Collapse */}
        <div className="pointer-events-auto absolute top-2.5 right-3 z-20 flex items-center gap-1.5">
          {canAddTab && (
            <button
              type="button"
              onClick={() => setLauncherOpen((current) => !current)}
              aria-label="Open new tool tab"
              title="New tab"
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-full bg-muted/80 text-muted-foreground backdrop-blur-md transition-all hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer dark:bg-neutral-800/80",
                launcherOpen && "bg-accent text-accent-foreground",
              )}
            >
              <PlusIcon weight="regular" className="size-4" />
            </button>
          )}

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Hide panel"
              aria-label="Toggle workspace sidebar"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted/80 text-muted-foreground backdrop-blur-md transition-all hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer dark:bg-neutral-800/80"
            >
              <SidebarSimpleIcon className={cn("size-4", collapseIconDirection === "left" ? "" : "-scale-x-100")} />
            </button>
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
            <div className="flex h-full w-full flex-col pt-12">
              <EmptyWorkspace
                availableViews={launcherViews}
                onAdd={(view) => {
                  onAddTab(panel.id, view)
                  setLauncherOpen(false)
                }}
              />
            </div>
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
                  className={cn("absolute inset-0 top-12", !active && "pointer-events-none invisible")}
                >
                  {renderView(view, { panelId: panel.id, active })}
                </div>
              )
            })
          )}
        </div>
      </div>
    </section>
  )
}

/**
 * The active tab's pill. It slides between tabs instead of jumping, and
 * appears in place (no slide) the first time it is measured.
 */
function ActiveTabIndicator({ listRef, activeKey, layoutKey }: {
  listRef: RefObject<HTMLDivElement | null>
  activeKey: string
  layoutKey: string
}) {
  const [box, setBox] = useState<{ left: number; width: number } | null>(null)
  const placedRef = useRef(false)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const measure = () => {
      const tab = Array.from(list.querySelectorAll<HTMLElement>("[data-tab-key]"))
        .find((element) => element.dataset.tabKey === activeKey)
      if (!tab) {
        setBox(null)
        placedRef.current = false
        return
      }
      setBox({ left: tab.offsetLeft, width: tab.offsetWidth })
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeKey, layoutKey, listRef])

  useLayoutEffect(() => {
    if (box) placedRef.current = true
  }, [box])

  if (!box) return null
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-y-0 left-0 rounded-full bg-neutral-200/90 dark:bg-neutral-700/90 motion-reduce:transition-none",
        placedRef.current && "transition-[transform,width] duration-200 ease-[cubic-bezier(0.2,0,0,1)]",
      )}
      style={{ width: box.width, transform: `translateX(${box.left}px)` }}
    />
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
      <div className="flex h-full w-full min-h-0 items-center justify-center bg-transparent px-6 text-center">
        <p className="text-sm text-muted-foreground">All views are currently open in the workspace.</p>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full min-h-0 items-center justify-center bg-transparent px-6">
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
 * Left workspace panel container (the third panel).
 */
export function LeftDocumentWorkspace({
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
  const leftPanel =
    panels.find((panel) => panel.id === "left") ??
    panels.find((panel) => panel.id === "left-sidebar") ?? {
      id: "left",
      tabs: ["blocks"] as WorkspaceView[],
      activeTab: "blocks" as WorkspaceView,
    }

  if (!open || !leftPanel) return null

  return (
    <aside
      style={width ? { width: `${width}px` } : undefined}
      className={cn(
        "relative flex min-h-0 w-full shrink-0 flex-col bg-muted dark:bg-background max-md:!w-full",
        !width && "md:w-[min(28rem,36vw)]",
      )}
      aria-label="Left workspace panel"
      data-slot="left-document-workspace"
      data-vt="workspace-left"
    >
      <WorkspacePanelView
        panel={leftPanel}
        allPanels={panels}
        onAddTab={onAddTab}
        onRemoveTab={onRemoveTab}
        onActiveTabChange={onActiveTabChange}
        renderView={renderView}
        onCollapse={onClose}
        collapseIconDirection="left"
        sidebar
      />
      {onWidthChange && (
        <SidebarResizer
          side="right"
          onWidthChange={onWidthChange}
          minWidth={MIN_WORKSPACE_WIDTH}
          maxWidth={() => (typeof window !== "undefined" ? Math.max(MIN_WORKSPACE_WIDTH, window.innerWidth - 360) : MAX_WORKSPACE_WIDTH)}
          defaultWidth={DEFAULT_LEFT_WORKSPACE_WIDTH}
          ariaLabel="Resize left workspace panel"
          className="hidden md:flex"
        />
      )}
    </aside>
  )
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
      tabs: ["preview"] as WorkspaceView[],
      activeTab: "preview" as WorkspaceView,
    }

  if (!open || !rightPanel) return null

  return (
    <aside
      style={width ? { width: `${width}px` } : undefined}
      className={cn(
        "relative flex min-h-0 w-full shrink-0 flex-col bg-muted dark:bg-background max-md:!w-full",
        !width && "md:w-[min(32rem,42vw)]",
      )}
      aria-label="Workspace sidebar"
      data-slot="document-workspace"
      data-vt="workspace-right"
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

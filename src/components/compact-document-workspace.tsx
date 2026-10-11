import { useSyncExternalStore, type ComponentProps } from 'react'
import { WorkspacePanelView } from './document-workspace'
import type { WorkspacePanel, WorkspaceView } from '@/lib/editor-ui-store'

const query = '(max-width: 900px)'
function subscribe(callback: () => void) {
  const media = window.matchMedia(query)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}
export function useCompactWorkspace() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}

export function compactWorkspacePanel(panels: WorkspacePanel[], active: WorkspaceView): WorkspacePanel {
  const tabs = [...new Set(panels.flatMap(panel => panel.tabs))]
  return { id: 'compact', tabs, activeTab: tabs.includes(active) ? active : tabs.includes('editor') ? 'editor' : tabs[0] ?? 'editor' }
}

export function CompactDocumentWorkspace({ panels, active, onSelect, ...props }: {
  panels: WorkspacePanel[]
  active: WorkspaceView
  onSelect: (view: WorkspaceView) => void
} & Pick<ComponentProps<typeof WorkspacePanelView>, 'renderView' | 'onAddTab' | 'onRemoveTab'>) {
  const panel = compactWorkspacePanel(panels, active)
  return <WorkspacePanelView {...props} panel={panel} allPanels={[panel]} onActiveTabChange={(_, view) => onSelect(view)} />
}

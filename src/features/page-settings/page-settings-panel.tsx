import { Activity, lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AgentTab } from '@/features/local-agent/agent-tab';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { AgentDownloadPrompt } from '@/features/browser-editor/agent-download-prompt';
import { cn } from '@/lib/utils';
import { BlockTab } from './block-tab';
import { DocumentTab } from './document-tab';
import { useHasBlockOptions } from './block-options';
import { DocumentStatsButton } from './document-stats-button';

const HistoryTab = lazy(() => import('./history-tab').then((module) => ({ default: module.HistoryTab })));

const PANEL_OPEN_KEY = 'underleaf:page-settings-open';
const PANEL_TAB_KEY = 'underleaf:panel-tab';
/** Below this the panel would squeeze the page too far: it opens as a sheet instead. */
export const PAGE_SETTINGS_DOCK_QUERY = '(min-width: 1024px)';
/** Width the docked panel takes from the desk, for anything laid out beside it. */
export const PAGE_SETTINGS_PANEL_PX = 380;

export const PANEL_TABS = [
  { id: 'agent', label: 'Agent' },
  { id: 'document', label: 'Document' },
  { id: 'block', label: 'Block' },
  { id: 'history', label: 'History' },
] as const;
export type PanelTab = (typeof PANEL_TABS)[number]['id'];

/** Whether the page panel is shown, remembered between documents. Closed by default. */
export function usePageSettingsOpen(): [boolean, (next: boolean | ((current: boolean) => boolean)) => void] {
  return useStoredState(PANEL_OPEN_KEY, false, (stored) => stored === 'true');
}

/** The panel's open tab, remembered between documents. */
export function usePanelTab(): [PanelTab, (next: PanelTab) => void] {
  const [tab, setTab] = useStoredState<PanelTab>(PANEL_TAB_KEY, 'document', (stored) => PANEL_TABS.find((candidate) => candidate.id === stored)?.id ?? 'document');
  return [tab, setTab];
}

function useStoredState<T>(key: string, fallback: T, parse: (stored: string | null) => T): [T, (next: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState(() => {
    try {
      return parse(window.localStorage.getItem(key));
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Private windows: the choice lasts for this visit only.
    }
  }, [key, value]);
  return [value, setValue];
}

/**
 * The column beside the page, in tabs: Agent, Document (look, page, header and
 * footer), Block (when the selection has its own settings), and History.
 * Docked over one edge of the desk in a wide window (the side is a setting), or the body of a sheet.
 * Render inside `<Plate>`: Block, History, and document statistics work on the editor.
 *
 * With `agentSessionId` (a file opened with `underleaf open`) it leads with
 * the Agent tab, which hands requests to Claude or Codex on this computer.
 * With `agentDownloadPrompt` (the browser editor) the Agent tab is still there,
 * asking the person to get the app.
 */
export function PageSettingsPanel({ tab, onTabChange, agentSessionId, agentDownloadPrompt = false, historyDocumentId, onPreviewVersion, inSheet = false, side = 'right', className, style, ...rest }: {
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  agentSessionId?: string;
  agentDownloadPrompt?: boolean;
  /** Document id for the History tab; omitted for browser drafts with no file history. */
  historyDocumentId?: string;
  /** Opens full-page preview for a saved version. */
  onPreviewVersion?: (versionId: string) => void;
  /** In a sheet, whose close button sits in the top right corner beside the tabs. */
  inSheet?: boolean;
  /** The window edge it docks to. */
  side?: 'left' | 'right';
  className?: string;
  style?: CSSProperties;
  inert?: boolean;
  'aria-hidden'?: boolean;
}) {
  const configurable = useHasBlockOptions();
  const tabs = PANEL_TABS.filter(({ id }) => {
    if (id === 'agent') return agentSessionId || agentDownloadPrompt;
    if (id === 'history') return Boolean(historyDocumentId);
    return id !== 'block' || configurable;
  });
  const active = tabs.some((candidate) => candidate.id === tab) ? tab : 'document';
  useEffect(() => {
    if (tab === 'block' && !configurable) onTabChange('document');
    if (tab === 'history' && !historyDocumentId) onTabChange('document');
  }, [configurable, historyDocumentId, tab, onTabChange]);
  const [visited, setVisited] = useState<PanelTab[]>([active]);
  if (!visited.includes(active)) setVisited([...visited, active]);
  const agentWorking = useLocalAgentStore((state) => state.running);
  return (
    <aside aria-label="Document panel" style={style} {...rest} className={cn('flex min-h-0 flex-col overflow-hidden bg-background', !inSheet && (side === 'right' ? 'border-l' : 'border-r'), !inSheet && 'border-black/[0.07] dark:border-white/[0.07]', className)}>
      {/* Docked, the panel runs up into the title bar: its top bar holds the window's actions (HeaderActions sits over it) and moves the window. */}
      {!inSheet && <div data-app-drag aria-hidden className="h-13 shrink-0" />}
      <Tabs value={active} onValueChange={(value) => onTabChange(value as PanelTab)} className="min-h-0 flex-1 gap-0">
        <div className={cn('flex shrink-0 items-center gap-1 px-2.5 pb-1.5', inSheet ? 'pt-2.5 pr-11' : 'pt-0.5')}>
          {/* A segmented control: its selected pill slides to the chosen tab, as the system's does. */}
          <TabsList className="relative h-7 min-w-0 flex-1 rounded-md bg-secondary p-[2px] group-data-horizontal/tabs:h-7">
            <TabsPrimitive.Indicator
              data-panel-tab-indicator=""
              className="absolute left-[var(--active-tab-left)] top-[var(--active-tab-top)] h-[var(--active-tab-height)] w-[var(--active-tab-width)] rounded-[5px] bg-background shadow-xs transition-[left,width] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none dark:bg-white/12"
            />
            {tabs.map((candidate) => (
              <TabsTrigger
                key={candidate.id}
                value={candidate.id}
                data-tour={`panel-tab-${candidate.id}`}
                className="z-[1] h-full rounded-[5px] border-0 px-1 text-xs data-active:bg-transparent data-active:shadow-none dark:data-active:border-0 dark:data-active:bg-transparent"
              >
                {candidate.label}
                {/* The agent keeps working while another tab is open: say so on its tab. */}
                {candidate.id === 'agent' && agentWorking && active !== 'agent' && (
                  <span aria-label="working" className="relative ml-0.5 flex size-1.5">
                    <span className="absolute inset-0 animate-ping rounded-full bg-brand/60" />
                    <span className="relative size-1.5 rounded-full bg-brand" />
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
          <DocumentStatsButton />
        </div>
        {tabs.map((candidate) => (
          <TabsContent
            key={candidate.id}
            value={candidate.id}
            keepMounted
            // Agent and History scroll their own lists and keep their bottom action bars pinned.
            className={candidate.id === 'agent' || candidate.id === 'history' ? 'flex min-h-0 flex-col' : 'min-h-0 overflow-y-auto overscroll-contain pb-3 [scrollbar-width:thin]'}
          >
            {/* A tab once opened stays built but hidden, so going back to it is instant and keeps its scroll;
                hidden, React holds its updates (Activity) so it costs nothing while you type. */}
            {visited.includes(candidate.id) ? (
              <Activity mode={candidate.id === active ? 'visible' : 'hidden'}>
                {candidate.id === 'agent' && agentSessionId && <AgentTab liveSessionId={agentSessionId} />}
                {candidate.id === 'agent' && !agentSessionId && agentDownloadPrompt && <AgentDownloadPrompt />}
                {candidate.id === 'block' && <BlockTab />}
                {candidate.id === 'document' && <DocumentTab />}
                {candidate.id === 'history' && historyDocumentId && (
                  <Suspense fallback={null}>
                    <HistoryTab documentId={historyDocumentId} onPreviewVersion={onPreviewVersion} />
                  </Suspense>
                )}
              </Activity>
            ) : null}
          </TabsContent>
        ))}
      </Tabs>
    </aside>
  );
}

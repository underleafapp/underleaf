import { useEffect, useState, type CSSProperties } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AgentTab } from '@/features/local-agent/agent-tab';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { AgentDownloadPrompt } from '@/features/browser-editor/agent-download-prompt';
import { cn } from '@/lib/utils';
import { BlockTab } from './block-tab';
import { DocumentTab } from './document-tab';
import { InfoTab } from './info-tab';
import { InsertTab } from './insert-tab';

const PANEL_OPEN_KEY = 'underleaf:page-settings-open';
const PANEL_TAB_KEY = 'underleaf:panel-tab';
/** Below this the panel would squeeze the page too far: it opens as a sheet instead. */
export const PAGE_SETTINGS_DOCK_QUERY = '(min-width: 1024px)';
/** Width the docked panel takes from the desk, for anything laid out beside it. */
export const PAGE_SETTINGS_PANEL_PX = 380;

export const PANEL_TABS = [
  { id: 'agent', label: 'Agent' },
  { id: 'insert', label: 'Insert' },
  { id: 'block', label: 'Block' },
  { id: 'document', label: 'Document' },
  { id: 'info', label: 'Info' },
] as const;
export type PanelTab = (typeof PANEL_TABS)[number]['id'];

/** Whether the page panel is shown, remembered between documents. Closed by default. */
export function usePageSettingsOpen(): [boolean, (next: boolean | ((current: boolean) => boolean)) => void] {
  return useStoredState(PANEL_OPEN_KEY, false, (stored) => stored === 'true');
}

/** Tabs remembered under their old names. */
const RENAMED_TABS: Record<string, PanelTab> = { style: 'document', format: 'block' };

/** The panel's open tab, remembered between documents. */
export function usePanelTab(): [PanelTab, (next: PanelTab) => void] {
  const [tab, setTab] = useStoredState<PanelTab>(PANEL_TAB_KEY, 'document', (stored) => PANEL_TABS.find((candidate) => candidate.id === (RENAMED_TABS[stored ?? ''] ?? stored))?.id ?? 'document');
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
 * The column beside the page, in tabs: insert blocks, the block at the caret,
 * the whole document (look, page, header and footer), and counts. Document
 * writes `publishing`, so the page and the PDF change together.
 * Docked over one edge of the desk in a wide window (the side is a setting), or the body of a sheet.
 * Render inside `<Plate>`: Insert, Format and Info work on the editor.
 *
 * With `agentSessionId` (a file opened with `underleaf open`) it leads with
 * the Agent tab, which hands requests to Claude or Codex on this computer.
 * With `agentDownloadPrompt` (the browser editor) the Agent tab is still there,
 * asking the person to get the app.
 */
export function PageSettingsPanel({ tab, onTabChange, agentSessionId, agentDownloadPrompt = false, inSheet = false, side = 'right', className, style, ...rest }: {
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  agentSessionId?: string;
  agentDownloadPrompt?: boolean;
  /** In a sheet, whose close button sits in the top right corner beside the tabs. */
  inSheet?: boolean;
  /** The window edge it docks to. */
  side?: 'left' | 'right';
  className?: string;
  style?: CSSProperties;
  inert?: boolean;
  'aria-hidden'?: boolean;
}) {
  const tabs = agentSessionId || agentDownloadPrompt ? PANEL_TABS : PANEL_TABS.filter((candidate) => candidate.id !== 'agent');
  const active = tabs.some((candidate) => candidate.id === tab) ? tab : 'document';
  const agentWorking = useLocalAgentStore((state) => state.running);
  return (
    <aside aria-label="Document panel" style={style} {...rest} className={cn('flex min-h-0 flex-col overflow-hidden bg-background', !inSheet && (side === 'right' ? 'border-l' : 'border-r'), !inSheet && 'border-black/[0.07] dark:border-white/[0.07]', className)}>
      {/* Docked, the panel runs up into the title bar: its top bar holds the window's actions (HeaderActions sits over it) and moves the window. */}
      {!inSheet && <div data-app-drag aria-hidden className="h-13 shrink-0" />}
      <Tabs value={active} onValueChange={(value) => onTabChange(value as PanelTab)} className="min-h-0 flex-1 gap-0">
        <div className={cn('flex shrink-0 px-2.5 pb-1.5', inSheet ? 'pt-2.5 pr-11' : 'pt-0.5')}>
          {/* A pill track whose selected pill fills it edge to edge: no inset, no borders. */}
          <TabsList className="h-7 min-w-0 flex-1 rounded-md bg-secondary p-[2px] group-data-horizontal/tabs:h-7">
            {tabs.map((candidate) => (
              <TabsTrigger
                key={candidate.id}
                value={candidate.id}
                data-tour={`panel-tab-${candidate.id}`}
                className="h-full rounded-[5px] border-0 px-1 text-xs data-active:shadow-none dark:data-active:border-0 dark:data-active:bg-white/12"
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
        </div>
        {tabs.map((candidate) => (
          <TabsContent
            key={candidate.id}
            value={candidate.id}
            // The agent tab scrolls its own transcript and keeps its composer pinned.
            className={candidate.id === 'agent' ? 'flex min-h-0 flex-col' : 'min-h-0 overflow-y-auto overscroll-contain pb-3 [scrollbar-width:thin]'}
          >
            {candidate.id === 'agent' && agentSessionId && <AgentTab liveSessionId={agentSessionId} />}
            {candidate.id === 'agent' && !agentSessionId && agentDownloadPrompt && <AgentDownloadPrompt />}
            {candidate.id === 'insert' && <InsertTab />}
            {candidate.id === 'block' && <BlockTab />}
            {candidate.id === 'document' && <DocumentTab />}
            {candidate.id === 'info' && <InfoTab />}
          </TabsContent>
        ))}
      </Tabs>
    </aside>
  );
}

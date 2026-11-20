import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowCounterClockwiseIcon, ArrowUpIcon, CheckIcon, SpinnerGapIcon, StopIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useEditorRef, useEditorSelector, usePluginOption, type PlateEditor } from 'platejs/react';
import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, LOCAL_AGENT_PROMPT_MAX, LOCAL_AGENT_SELECTION_MAX, type LocalAgentInfo, type LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Textarea } from '@/components/ui/textarea';
import { agentStepLabel } from './agent-step-label';
import { listLocalAgents } from './local-agent-client';
import { useLocalAgentStore, type AgentTurn } from './local-agent-store';

type Selection = NonNullable<LocalAgentRunRequest['selection']>;

/** What the person has selected: selected blocks, else a text range. */
function readSelection(editor: PlateEditor): Selection | undefined {
  const blocks = editor.getApi(BlockSelectionPlugin).blockSelection.getNodes({ sort: true });
  if (blocks.length > 0) {
    const text = blocks.map(([, path]) => editor.api.string(path)).join('\n');
    return { text: text.slice(0, LOCAL_AGENT_SELECTION_MAX), blockIds: blockIds(blocks.map(([node]) => node)) };
  }
  const range = editor.selection;
  if (!range || editor.api.isCollapsed()) return undefined;
  const text = editor.api.string(range);
  if (!text.trim()) return undefined;
  const highest = [...editor.api.blocks({ at: range, mode: 'highest' })].map(([node]) => node);
  return { text: text.slice(0, LOCAL_AGENT_SELECTION_MAX), blockIds: blockIds(highest) };
}

function blockIds(nodes: readonly unknown[]): string[] {
  return nodes.flatMap((node) => {
    const id = (node as { id?: unknown }).id;
    return typeof id === 'string' && id.length <= 128 ? [id] : [];
  }).slice(0, 50);
}

/** A short preview of the selection, recomputed as it changes. */
function useSelectionPreview(): string | undefined {
  const selectedIds = usePluginOption(BlockSelectionPlugin, 'selectedIds') as Set<string> | undefined;
  const textPreview = useEditorSelector((editor) => {
    const range = editor.selection;
    if (!range || editor.api.isCollapsed()) return undefined;
    return editor.api.string(range).trim().slice(0, 80) || undefined;
  }, []);
  if (selectedIds && selectedIds.size > 0) return selectedIds.size === 1 ? '1 block' : `${selectedIds.size} blocks`;
  return textPreview;
}

/**
 * Ask Claude Code or Codex, installed on this computer, to work on the open
 * file. The agent edits through Underleaf's own tools, so its changes land on
 * the page as it works and each one is a version in the file's history.
 * Only in the local editor (`underleaf open`). Render inside `<Plate>`.
 */
export function AgentTab({ liveSessionId }: { liveSessionId: string }) {
  const editor = useEditorRef();
  const { agent, turns, running, focusRequest, setAgent, send, stop, reset } = useLocalAgentStore();
  const [agents, setAgents] = useState<LocalAgentInfo[] | undefined>();
  const [enabled, setEnabled] = useState(true);
  const [draft, setDraft] = useState('');
  const [includeSelection, setIncludeSelection] = useState(true);
  const selectionPreview = useSelectionPreview();
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    listLocalAgents(controller.signal).then(
      (result) => { setEnabled(result.enabled); setAgents(result.agents); },
      () => { if (!controller.signal.aborted) { setEnabled(false); setAgents([]); } },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => { if (focusRequest > 0) composerRef.current?.focus(); }, [focusRequest]);
  useEffect(() => { setIncludeSelection(true); }, [selectionPreview]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [turns]);

  const current = agents?.find((candidate) => candidate.id === agent);
  const available = current?.available ?? false;
  const name = LOCAL_AGENT_NAMES[agent];

  const submit = () => {
    const prompt = draft.trim();
    if (!prompt || running || !available) return;
    const selection = includeSelection ? readSelection(editor) : undefined;
    setDraft('');
    void send({ sessionId: liveSessionId, prompt: prompt.slice(0, LOCAL_AGENT_PROMPT_MAX), ...(selection ? { selection } : {}) });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  if (!enabled) {
    return <Notice>Agents can be started from the editor that <code className="font-mono text-2xs">underleaf open</code> serves. Open this file that way to use one here.</Notice>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-1.5 pb-2">
        <Segmented
          label="Agent"
          value={agent}
          options={LOCAL_AGENT_IDS.map((id) => ({ value: id, label: LOCAL_AGENT_NAMES[id], title: running ? 'Wait for the current request to finish' : `Ask ${LOCAL_AGENT_NAMES[id]}` }))}
          onChange={setAgent}
          className="flex-1"
        />
        <Button
          variant="ghost"
          size="icon-sm"
          title="New conversation"
          aria-label="New conversation"
          disabled={running || turns.length === 0}
          onClick={reset}
        >
          <ArrowCounterClockwiseIcon className="size-4" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 [scrollbar-width:thin]" aria-live="polite">
        {turns.length === 0 && (
          agents && !available
            ? <Notice>{name} isn't installed on this computer, or isn't on your PATH. Install it and sign in, then reopen this file.</Notice>
            : <Notice>Ask {name} to draft, rewrite or check this document. Its changes appear on the page as it works, and each one is saved as a version you can restore.</Notice>
        )}
        <div className="flex flex-col gap-4 pb-3">
          {turns.map((turn) => <Turn key={turn.id} turn={turn} />)}
        </div>
        <div ref={endRef} />
      </div>

      <div className="shrink-0 border-t border-line px-3 pt-2.5 pb-3">
        {selectionPreview && includeSelection && (
          <div className="mb-1.5 flex min-w-0 items-center gap-1 rounded-md bg-secondary py-0.5 pr-0.5 pl-2 text-2xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">Selection: {selectionPreview}</span>
            <Button variant="ghost" size="icon-xs" aria-label="Don't send the selection" title="Don't send the selection" onClick={() => setIncludeSelection(false)}>
              <XIcon className="size-3" />
            </Button>
          </div>
        )}
        <div className="relative">
          <Textarea
            ref={composerRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={available ? `Ask ${name}…` : `${name} isn't available`}
            aria-label={`Message ${name}`}
            disabled={!available}
            maxLength={LOCAL_AGENT_PROMPT_MAX}
            rows={2}
            className="max-h-40 min-h-16 resize-none pr-10 text-ui md:text-ui"
          />
          {running ? (
            <Button variant="secondary" size="icon-sm" className="absolute right-1.5 bottom-1.5" aria-label="Stop" title="Stop" onClick={stop}>
              <StopIcon className="size-3.5" weight="fill" />
            </Button>
          ) : (
            <Button variant="default" size="icon-sm" className="absolute right-1.5 bottom-1.5" aria-label="Send" title="Send (Enter)" disabled={!draft.trim() || !available} onClick={submit}>
              <ArrowUpIcon className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Turn({ turn }: { turn: AgentTurn }) {
  return (
    <div className="flex flex-col gap-2 pt-1">
      <div className="ml-6 self-end rounded-md bg-secondary px-2.5 py-1.5 text-ui whitespace-pre-wrap break-words text-foreground">
        {turn.selection && <div className="mb-1 truncate border-l-2 border-line-strong pl-1.5 text-2xs text-muted-foreground">{turn.selection}</div>}
        {turn.prompt}
      </div>
      {turn.items.map((item, index) => item.kind === 'text'
        ? <p key={index} className="px-0.5 text-ui whitespace-pre-wrap break-words text-foreground/90">{item.text}</p>
        : (
          <div key={item.step.id} className="flex min-w-0 items-start gap-1.5 px-0.5 text-xs text-muted-foreground" title={item.step.error}>
            <span className="mt-px shrink-0">
              {item.step.status === 'running' && <SpinnerGapIcon className="size-3.5 animate-spin" />}
              {item.step.status === 'done' && <CheckIcon className="size-3.5" />}
              {item.step.status === 'failed' && <WarningCircleIcon className="size-3.5 text-destructive" />}
            </span>
            <span className="min-w-0 truncate">{agentStepLabel(item.step)}</span>
          </div>
        ))}
      {turn.status === 'running' && turn.items.length === 0 && (
        <div className="flex items-center gap-1.5 px-0.5 text-xs text-muted-foreground">
          <SpinnerGapIcon className="size-3.5 animate-spin" /> Starting {LOCAL_AGENT_NAMES[turn.agent]}…
        </div>
      )}
      {turn.status === 'failed' && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive break-words">{turn.error ?? 'The agent stopped with an error.'}</p>
      )}
      {turn.status === 'cancelled' && <p className="px-0.5 text-xs text-muted-foreground">Stopped.</p>}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="px-1 py-3 text-ui leading-relaxed text-muted-foreground">{children}</p>;
}

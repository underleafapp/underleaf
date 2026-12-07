import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowUpIcon, NotePencilIcon, PencilSimpleIcon, PlayIcon, StopIcon, XIcon } from '@phosphor-icons/react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useEditorRef, useEditorSelector, usePluginOption, type PlateEditor } from 'platejs/react';
import { LOCAL_AGENT_NAMES, LOCAL_AGENT_PROMPT_MAX, LOCAL_AGENT_SELECTION_MAX, type LocalAgentInfo, type LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

import { cn } from '@/lib/utils';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { AgentHistory } from './agent-history';
import { AgentPicker } from './agent-picker';
import { CommandApprovals, CommandModeToggle } from './command-approvals';
import { usableAgents, useEnabledAgents } from './enabled-agents';
import { AgentSetup, AgentWelcome, DOCUMENT_IDEAS, markIntroSeen } from './agent-welcome';
import { Reply, Request } from './agent-turn';
import { desktopApp } from '@/lib/desktop-app';
import { listLocalAgents } from './local-agent-client';
import { useLocalAgentStore, type QueuedMessage } from './local-agent-store';
import { editorBridge, setDocumentBridge } from './document-bridge';
import { PendingHighlights } from './turn-review';
import { currentChat } from './local-agent-store';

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

/** The last list of agents, so reopening the tab shows it at once while the list is asked for again. */
let lastAgents: LocalAgentInfo[] | undefined;

/**
 * Ask Claude or Codex, installed on this computer, to work on the open
 * file. The agent edits through Underleaf's own tools, so its changes land on
 * the page as it works and each one is a version in the file's history.
 * Only in the local editor (`underleaf open`). Render inside `<Plate>`.
 */
export function AgentTab({ liveSessionId }: { liveSessionId: string }) {
  const editor = useEditorRef();
  const { agent, models, efforts, turns, chats, queue, queuePaused, running, focusRequest, setAgent, setModel, setEffort, send, stop, reset, editQueued, removeQueued, resumeQueue, openSession, openChat, deleteChat } = useLocalAgentStore();
  const state = useLocalAgentStore();
  const openChatRow = currentChat(state);
  const [agents, setAgents] = useState<LocalAgentInfo[] | undefined>(lastAgents);
  const [enabled, setEnabled] = useState(true);
  const [draft, setDraft] = useState('');
  const [includeSelection, setIncludeSelection] = useState(true);
  const selectionPreview = useSelectionPreview();
  const suggestion = useRotatingSuggestion(!draft && !running && turns.length > 0);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    listLocalAgents(controller.signal).then(
      (result) => { setEnabled(result.enabled); lastAgents = result.agents; setAgents(result.agents); },
      () => { if (!controller.signal.aborted) { setEnabled(false); setAgents([]); } },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => { void openSession(liveSessionId); }, [liveSessionId, openSession]);
  useEffect(() => {
    setDocumentBridge(editorBridge(editor));
    return () => setDocumentBridge(undefined);
  }, [editor]);
  useEffect(() => { if (focusRequest > 0) composerRef.current?.focus(); }, [focusRequest]);
  useEffect(() => { setIncludeSelection(true); }, [selectionPreview]);

  const current = agents?.find((candidate) => candidate.id === agent);
  const available = current?.available ?? false;
  const off = useEnabledAgents((state) => state.off);
  const usable = useMemo(() => usableAgents(agents, off), [agents, off]);
  const noneInstalled = agents !== undefined && usable.length === 0;
  const name = LOCAL_AGENT_NAMES[agent];

  // Start on whichever assistant is installed and switched on, without asking.
  const offered = usable.some((candidate) => candidate.id === agent);
  useEffect(() => {
    if (!agents || (available && offered) || running || turns.length > 0) return;
    if (usable[0]) setAgent(usable[0].id);
  }, [agents, available, offered, usable, running, turns.length, setAgent]);

  const pickIdea = (idea: string) => {
    setDraft(idea);
    requestAnimationFrame(() => {
      const composer = composerRef.current;
      if (!composer) return;
      composer.focus();
      composer.setSelectionRange(idea.length, idea.length);
    });
  };

  const submit = () => {
    const prompt = draft.trim();
    if (!prompt || !available) return;
    const selection = includeSelection ? readSelection(editor) : undefined;
    setDraft('');
    markIntroSeen();
    void send({ sessionId: liveSessionId, prompt: prompt.slice(0, LOCAL_AGENT_PROMPT_MAX), ...(selection ? { selection } : {}) });
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit();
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
      <PendingHighlights turns={turns} />
      <div className="relative min-h-0 flex-1">
        {turns.length === 0 ? (
          <div className="h-full overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {noneInstalled
              ? <AgentSetup />
              : <AgentWelcome hasSelection={Boolean(selectionPreview)} onPick={pickIdea} />}
          </div>
        ) : (
          <MessageScrollerProvider autoScroll>
            <MessageScroller>
              <MessageScrollerViewport aria-label="Conversation">
                <MessageScrollerContent aria-busy={running} className="gap-4 px-3 pt-1 pb-4">
                  {turns.flatMap((turn) => [
                    <MessageScrollerItem key={turn.id} messageId={turn.id} scrollAnchor>
                      <Request turn={turn} />
                    </MessageScrollerItem>,
                    <MessageScrollerItem key={`${turn.id}:reply`} messageId={`${turn.id}:reply`}>
                      <Reply turn={turn} />
                    </MessageScrollerItem>,
                  ])}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}
      </div>

      <form className="shrink-0 px-3 pt-1 pb-3" onSubmit={onSubmit}>
        <CommandApprovals session={liveSessionId} />
        {queue.length > 0 && <QueueList queue={queue} paused={queuePaused && !running} onEdit={editQueued} onRemove={removeQueued} onResume={resumeQueue} />}
        <InputGroup className="has-disabled:opacity-100 has-[textarea:disabled]:opacity-40 has-[[data-slot=input-group-control]:focus-visible]:ring-0">
          {selectionPreview && includeSelection && (
            <InputGroupAddon align="block-start" className="pb-0">
              <div className="flex min-w-0 flex-1 items-center gap-1 rounded-md bg-background/70 py-0.5 pr-0.5 pl-2 text-2xs font-normal text-muted-foreground dark:bg-background/40">
                <span className="min-w-0 flex-1 truncate">Selection: {selectionPreview}</span>
                <InputGroupButton size="icon-xs" aria-label="Don't send the selection" title="Don't send the selection" onClick={() => setIncludeSelection(false)}>
                  <XIcon className="size-3" />
                </InputGroupButton>
              </div>
            </InputGroupAddon>
          )}
          <InputGroupTextarea
            ref={composerRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={noneInstalled
              ? 'Install an assistant to start'
              : running ? 'Queue another request'
              : turns.length > 0 ? `Follow up, or try “${suggestion}”` : 'Ask for an edit, a draft or a check…'}
            aria-label={`Message ${name}`}
            disabled={!available}
            maxLength={LOCAL_AGENT_PROMPT_MAX}
            rows={2}
            className="max-h-40 min-h-12 px-2.5 text-ui md:text-ui"
          />
          <InputGroupAddon align="block-end" className="gap-1 pt-0">
            {!noneInstalled && (
              <AgentPicker agent={agent} model={models[agent]} effort={efforts[agent]} agents={agents} running={running} onPick={(next, nextModel) => { setAgent(next); setModel(nextModel); }} onEffortChange={setEffort} />
            )}
            {!noneInstalled && desktopApp()?.agents?.approve && <CommandModeToggle />}
            <AgentHistory chats={chats} current={openChatRow} disabled={running} onOpen={openChat} onDelete={deleteChat} />
            {turns.length > 0 && !running && (
              <InputGroupButton size="icon-sm" className={'text-muted-foreground hover:text-foreground'} aria-label="New chat" title="New chat" onClick={reset}>
                <NotePencilIcon className="size-3.5" />
              </InputGroupButton>
            )}
            {running && !draft.trim() ? (
              <InputGroupButton variant="secondary" size="icon-sm" className="relative ml-auto animate-scale-in" aria-label="Stop" title="Stop" onClick={stop}>
                {/* A ring that keeps turning while the agent works. */}
                <span aria-hidden className="absolute -inset-0.5 animate-spin rounded-full border-2 border-transparent border-t-brand [animation-duration:1.1s]" />
                <StopIcon className="size-3.5" weight="fill" />
              </InputGroupButton>
            ) : (
              <InputGroupButton type="submit" variant="default" size="icon-sm" className={cn('transition-transform active:scale-90 enabled:hover:-translate-y-px', turns.length === 0 && chats.length === 0 && 'ml-auto')} aria-label={running ? 'Add to the queue' : 'Send'} title={running ? 'Add to the queue (Enter)' : 'Send (Enter)'} disabled={!draft.trim() || !available}>
                <ArrowUpIcon className="size-3.5" />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  );
}

/** One of the starter ideas, changing every few seconds while `active`, as a hint in the composer. */
function useRotatingSuggestion(active: boolean): string {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % DOCUMENT_IDEAS.length), 4000);
    return () => window.clearInterval(timer);
  }, [active]);
  return DOCUMENT_IDEAS[index % DOCUMENT_IDEAS.length]!.text.toLowerCase();
}

/** Requests waiting for the agent: change a line, drop it, or restart the queue after a stop. */
function QueueList({ queue, paused, onEdit, onRemove, onResume }: { queue: QueuedMessage[]; paused: boolean; onEdit: (id: string, prompt: string) => void; onRemove: (id: string) => void; onResume: () => void }) {
  const [editing, setEditing] = useState<string | undefined>();
  const [text, setText] = useState('');
  const commit = (id: string) => {
    if (text.trim()) onEdit(id, text);
    setEditing(undefined);
  };
  return (
    <ul className="mb-1.5 flex flex-col gap-1" aria-label="Waiting requests">
      {queue.map((item, index) => (
        <li key={item.id} className="flex min-w-0 animate-fade-in items-center gap-1.5 rounded-md bg-fill-hover py-1 pr-1 pl-2 text-xs">
          <span className="shrink-0 text-2xs text-ink-faint tabular-nums">{index + 1}</span>
          {editing === item.id ? (
            <input
              autoFocus
              value={text}
              maxLength={LOCAL_AGENT_PROMPT_MAX}
              aria-label="Edit the waiting request"
              className="min-w-0 flex-1 bg-transparent outline-none"
              onChange={(event) => setText(event.target.value)}
              onBlur={() => commit(item.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') { event.preventDefault(); commit(item.id); }
                if (event.key === 'Escape') { event.preventDefault(); setEditing(undefined); }
              }}
            />
          ) : (
            <span className="min-w-0 flex-1 truncate text-muted-foreground" title={item.prompt}>{item.prompt}</span>
          )}
          {index === 0 && paused && (
            <button type="button" className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-fill-pressed hover:text-foreground" aria-label="Run the waiting requests" title="Run the waiting requests" onClick={onResume}>
              <PlayIcon className="size-3" weight="fill" />
            </button>
          )}
          <button type="button" className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-fill-pressed hover:text-foreground" aria-label="Edit" title="Edit" onMouseDown={(event) => event.preventDefault()} onClick={() => { setText(item.prompt); setEditing(item.id); }}>
            <PencilSimpleIcon className="size-3" />
          </button>
          <button type="button" className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-fill-pressed hover:text-foreground" aria-label="Remove" title="Remove" onMouseDown={(event) => event.preventDefault()} onClick={() => onRemove(item.id)}>
            <XIcon className="size-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="px-1 py-3 text-ui leading-relaxed text-muted-foreground">{children}</p>;
}

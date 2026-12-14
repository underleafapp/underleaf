import { NotePencilIcon } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useEditorRef, useEditorSelector, usePluginOption, type PlateEditor } from 'platejs/react';
import {
  LOCAL_AGENT_PROMPT_MAX,
  LOCAL_AGENT_SELECTION_MAX,
  type LocalAgentInfo,
  type LocalAgentRunRequest,
} from '@underleaf/contracts/agent/local-agent';

import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { AgentComposer } from './agent-composer';
import { AgentSetup, AgentWelcome, DOCUMENT_IDEAS, markIntroSeen } from './agent-welcome';
import { Reply, Request } from './agent-turn';
import { editorBridge, setDocumentBridge } from './document-bridge';
import { usableAgents, useEnabledAgents } from './enabled-agents';
import { listLocalAgents } from './local-agent-client';
import { currentChat, useLocalAgentStore } from './local-agent-store';
import { useAgentAttachments } from './agent-attachments';
import { AgentHistory } from './agent-history';
import { PendingHighlights } from './turn-review';

/** The request sent when the person attaches files and writes nothing. */
const ARRANGE_ATTACHMENTS = 'Put these into the document and arrange them.';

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
  return nodes
    .flatMap((node) => {
      const id = (node as { id?: unknown }).id;
      return typeof id === 'string' && id.length <= 128 ? [id] : [];
    })
    .slice(0, 50);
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
 * Ask Claude, Codex, Antigravity or OpenCode, installed on this computer, to
 * work on the open file. The agent edits through Underleaf's own tools, so its
 * changes land on the page as it works and each one is a version in History.
 * Only in the local editor (`underleaf open`). Render inside `<Plate>`.
 */
export function AgentTab({ liveSessionId }: { liveSessionId: string }) {
  const editor = useEditorRef();
  const {
    agent,
    models,
    efforts,
    turns,
    chats,
    queue,
    queuePaused,
    running,
    focusRequest,
    setAgent,
    setModel,
    setEffort,
    send,
    stop,
    reset,
    editQueued,
    removeQueued,
    resumeQueue,
    openSession,
    openChat,
    deleteChat,
  } = useLocalAgentStore();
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
      (result) => {
        setEnabled(result.enabled);
        lastAgents = result.agents;
        setAgents(result.agents);
      },
      () => {
        if (!controller.signal.aborted) {
          setEnabled(false);
          setAgents([]);
        }
      },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    void openSession(liveSessionId);
  }, [liveSessionId, openSession]);
  useEffect(() => {
    setDocumentBridge(editorBridge(editor));
    return () => setDocumentBridge(undefined);
  }, [editor]);
  useEffect(() => {
    if (focusRequest > 0) composerRef.current?.focus();
  }, [focusRequest]);
  useEffect(() => {
    setIncludeSelection(true);
  }, [selectionPreview]);

  const current = agents?.find((candidate) => candidate.id === agent);
  const available = current?.available ?? false;
  const off = useEnabledAgents((store) => store.off);
  const usable = useMemo(() => usableAgents(agents, off), [agents, off]);
  const noneInstalled = agents !== undefined && usable.length === 0;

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
    const pending = useAgentAttachments.getState();
    const attaching = pending.sessionId === liveSessionId ? pending.items : [];
    if (!available || attaching.some((item) => item.status === 'saving')) return;
    const attachments = attaching.some((item) => item.status === 'ready') ? pending.take() : [];
    const prompt = draft.trim() || (attachments.length > 0 ? ARRANGE_ATTACHMENTS : '');
    if (!prompt) return;
    const selection = includeSelection ? readSelection(editor) : undefined;
    setDraft('');
    markIntroSeen();
    void send({
      sessionId: liveSessionId,
      prompt: prompt.slice(0, LOCAL_AGENT_PROMPT_MAX),
      ...(selection ? { selection } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
    });
  };

  if (!enabled) {
    return (
      <Notice>
        Agents can be started from the editor that <code className="font-mono text-2xs">underleaf open</code> serves.
        Open this file that way to use one here.
      </Notice>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PendingHighlights turns={turns} />
      {(turns.length > 0 || chats.length > 0) && (
        <div className="flex h-8 shrink-0 items-center gap-0.5 pr-2.5 pl-3.5" data-underleaf-ui>
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={openChatRow?.title}>
            {openChatRow?.title ?? 'New chat'}
          </p>
          <AgentHistory chats={chats} current={openChatRow} disabled={running} onOpen={openChat} onDelete={deleteChat} />
          <button
            type="button"
            onClick={reset}
            disabled={running || turns.length === 0}
            aria-label="New chat"
            title="New chat"
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-40"
          >
            <NotePencilIcon className="size-4" />
          </button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {turns.length === 0 ? (
          <div className="h-full overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {noneInstalled ? (
              <AgentSetup />
            ) : (
              <AgentWelcome
                hasSelection={Boolean(selectionPreview)}
                mood={draft.trim().length > 0 ? 'listening' : 'idle'}
                onPick={pickIdea}
              />
            )}
          </div>
        ) : (
          <MessageScrollerProvider autoScroll>
            <MessageScroller>
              <MessageScrollerViewport aria-label="Conversation">
                <MessageScrollerContent aria-busy={running} className="gap-4 px-3 pt-1 pb-4">
                  {turns.flatMap((turn, index) => [
                    <MessageScrollerItem key={turn.id} messageId={turn.id} scrollAnchor>
                      <Request turn={turn} />
                    </MessageScrollerItem>,
                    <MessageScrollerItem key={`${turn.id}:reply`} messageId={`${turn.id}:reply`}>
                      <Reply turn={turn} isLatest={index === turns.length - 1} />
                    </MessageScrollerItem>,
                  ])}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}
      </div>

      <AgentComposer
        sessionId={liveSessionId}
        composerRef={composerRef}
        agent={agent}
        model={models[agent]}
        effort={efforts[agent]}
        agents={agents}
        turns={turns}
        queue={queue}
        queuePaused={queuePaused}
        running={running}
        available={available}
        noneInstalled={noneInstalled}
        draft={draft}
        suggestion={suggestion}
        selectionPreview={selectionPreview}
        includeSelection={includeSelection}
        onDraftChange={setDraft}
        onIncludeSelectionChange={setIncludeSelection}
        onPickAgent={(next, nextModel) => {
          setAgent(next);
          setModel(nextModel);
        }}
        onEffortChange={setEffort}
        onEditQueued={editQueued}
        onRemoveQueued={removeQueued}
        onResumeQueue={resumeQueue}
        onSubmit={submit}
        onStop={stop}
      />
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

function Notice({ children }: { children: ReactNode }) {
  return <p className="px-3 py-3 text-ui leading-relaxed text-muted-foreground">{children}</p>;
}

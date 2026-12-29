import { IconButton } from '@/components/ui/icon-button';
import { Button } from '@/components/ui/button';
import { NotePencilIcon, WarningCircleIcon } from '@underleaf/document-export/product-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useEditorRef, useEditorSelector, usePluginOption } from 'platejs/react';
import {
  LOCAL_AGENT_NAMES,
  LOCAL_AGENT_PROMPT_MAX,
  type LocalAgentInfo,
} from '@underleaf/contracts/agent/local-agent';
import { readEditorSelection } from '@/editor/read-selection';
import { useSettingsStore } from '@/features/settings/settings-store';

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
import { usableAgents, useEnabledAgents } from './enabled-agents';
import { listLocalAgents } from './local-agent-client';
import { currentChat, useLocalAgentStore } from './local-agent-store';
import { useAgentAttachments } from './agent-attachments';
import { AgentHistory } from './agent-history';

/** The request sent when the person attaches files and writes nothing. */
const ARRANGE_ATTACHMENTS = 'Put these into the document and arrange them.';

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
 * Render inside `<Plate>`.
 */
export function AgentTab({ liveSessionId }: { liveSessionId: string }) {
  const editor = useEditorRef();
  const agent = useLocalAgentStore((s) => s.agent);
  const models = useLocalAgentStore((s) => s.models);
  const efforts = useLocalAgentStore((s) => s.efforts);
  const storeSessionId = useLocalAgentStore((s) => s.liveSessionId);
  const turns = useLocalAgentStore((s) => s.turns);
  const chatId = useLocalAgentStore((s) => s.chatId);
  const chatCreatedAt = useLocalAgentStore((s) => s.chatCreatedAt);
  const resume = useLocalAgentStore((s) => s.resume);
  const foreign = useLocalAgentStore((s) => s.foreign);
  const chatsLocked = useLocalAgentStore((s) => s.chatsLocked);
  const chats = useLocalAgentStore((s) => s.chats);
  const queue = useLocalAgentStore((s) => s.queue);
  const queuePaused = useLocalAgentStore((s) => s.queuePaused);
  const running = useLocalAgentStore((s) => s.running);
  const focusRequest = useLocalAgentStore((s) => s.focusRequest);
  const setAgent = useLocalAgentStore((s) => s.setAgent);
  const setModel = useLocalAgentStore((s) => s.setModel);
  const setEffort = useLocalAgentStore((s) => s.setEffort);
  const send = useLocalAgentStore((s) => s.send);
  const stop = useLocalAgentStore((s) => s.stop);
  const reset = useLocalAgentStore((s) => s.reset);
  const editQueued = useLocalAgentStore((s) => s.editQueued);
  const removeQueued = useLocalAgentStore((s) => s.removeQueued);
  const resumeQueue = useLocalAgentStore((s) => s.resumeQueue);
  const openSession = useLocalAgentStore((s) => s.openSession);
  const openChat = useLocalAgentStore((s) => s.openChat);
  const deleteChat = useLocalAgentStore((s) => s.deleteChat);
  const busyElsewhere = running && storeSessionId !== undefined && storeSessionId !== liveSessionId;
  const shownTurns = busyElsewhere ? [] : turns;
  const shownChats = busyElsewhere ? [] : chats;
  const openChatRow = useMemo(() => (busyElsewhere ? undefined : currentChat(useLocalAgentStore.getState())), [busyElsewhere, agent, chatId, chatCreatedAt, resume, foreign, turns]);
  const [agents, setAgents] = useState<LocalAgentInfo[] | undefined>(lastAgents);
  const [draft, setDraft] = useState('');
  const [includeSelection, setIncludeSelection] = useState(true);
  const selectionPreview = useSelectionPreview();
  const suggestion = useRotatingSuggestion(!draft && !running && shownTurns.length > 0);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let current = true;
    const refresh = () => {
      listLocalAgents().then(
        (result) => {
          if (!current) return;
          lastAgents = result.agents;
          setAgents(result.agents);
        },
        () => {
          if (current) setAgents([]);
        },
      );
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      current = false;
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    void openSession(liveSessionId);
  }, [liveSessionId, openSession]);
  useEffect(() => {
    if (!focusRequest) return;
    const { focusPrompt } = useLocalAgentStore.getState();
    if (focusPrompt) {
      useLocalAgentStore.setState({ focusPrompt: undefined });
      setDraft((current) => current ? current + '\n' + focusPrompt : focusPrompt);
    }
    setIncludeSelection(true);
    composerRef.current?.focus();
  }, [focusRequest]);
  useEffect(() => {
    setIncludeSelection(true);
  }, [selectionPreview]);

  const current = agents?.find((candidate) => candidate.id === agent);
  const signedOut = Boolean(current?.available && current.signedIn === false);
  const available = Boolean(current?.available && !signedOut && !busyElsewhere);
  const off = useEnabledAgents((store) => store.off);
  const usable = useMemo(() => usableAgents(agents, off), [agents, off]);
  const readyUsable = useMemo(() => usable.filter((candidate) => candidate.signedIn !== false), [usable]);
  const noneInstalled = agents !== undefined && usable.length === 0;

  // Start on whichever assistant is installed, signed in, and switched on, without asking.
  const offered = usable.some((candidate) => candidate.id === agent);
  useEffect(() => {
    if (!agents || (available && offered) || running || shownTurns.length > 0) return;
    if (readyUsable[0]) setAgent(readyUsable[0].id);
    else if (!offered && usable[0]) setAgent(usable[0].id);
  }, [agents, available, offered, readyUsable, usable, running, shownTurns.length, setAgent]);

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
    const selection = includeSelection ? readEditorSelection(editor) : null;
    setDraft('');
    markIntroSeen();
    void send({
      sessionId: liveSessionId,
      prompt: prompt.slice(0, LOCAL_AGENT_PROMPT_MAX),
      ...(selection ? { selection: { text: selection.text, blockIds: selection.blockIds, truncated: selection.truncated } } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {(shownTurns.length > 0 || shownChats.length > 0) && (
        <div className="flex h-8 shrink-0 items-center gap-0.5 pr-2.5 pl-3.5" data-underleaf-ui>
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={openChatRow?.title}>
            {openChatRow?.title ?? 'New chat'}
          </p>
          <AgentHistory chats={shownChats} current={openChatRow} disabled={running} onOpen={openChat} onDelete={deleteChat} />
          <IconButton
            type="button"
            onClick={reset}
            disabled={running || shownTurns.length === 0}
            aria-label="New chat"
            tooltip="New chat"
          >
            <NotePencilIcon className="size-4" />
          </IconButton>
        </div>
      )}
      {!busyElsewhere && (chatsLocked || foreign || signedOut) && (
        <div className="mx-2.5 mb-1.5 flex shrink-0 items-start gap-2 rounded-lg bg-fill-hover px-2.5 py-2 text-xs text-muted-foreground" data-underleaf-ui role="status">
          <WarningCircleIcon className="mt-px size-3.5 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            {signedOut ? (
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span>Sign in to {LOCAL_AGENT_NAMES[agent]} to send requests.</span>
                <Button size="xs" variant="outline" type="button" onClick={() => useSettingsStore.getState().openSettings('agents')}>Sign in</Button>
              </div>
            ) : chatsLocked ? (
              <span>Saved chats could not be read, so they are left untouched and new messages will not overwrite them.</span>
            ) : (
              <span>This conversation came from another copy of the document. Its history and source folders are not sent to the assistant.</span>
            )}
          </div>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {busyElsewhere ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-ui text-muted-foreground">
            Chipi is finishing a request on another document.
          </div>
        ) : shownTurns.length === 0 ? (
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
                  {shownTurns.flatMap((turn, index) => [
                    <MessageScrollerItem key={turn.id} messageId={turn.id} scrollAnchor>
                      <Request turn={turn} />
                    </MessageScrollerItem>,
                    <MessageScrollerItem key={`${turn.id}:reply`} messageId={`${turn.id}:reply`}>
                      <Reply turn={turn} isLatest={index === shownTurns.length - 1} />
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
        turns={shownTurns}
        queue={busyElsewhere ? [] : queue}
        queuePaused={queuePaused}
        running={busyElsewhere ? false : running}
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

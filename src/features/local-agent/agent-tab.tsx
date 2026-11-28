import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowCounterClockwiseIcon, ArrowUpIcon, CheckIcon, SpinnerGapIcon, StopIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useEditorRef, useEditorSelector, usePluginOption, type PlateEditor } from 'platejs/react';
import { LOCAL_AGENT_NAMES, LOCAL_AGENT_PROMPT_MAX, LOCAL_AGENT_SELECTION_MAX, type LocalAgentInfo, type LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group';
import { Message, MessageContent } from '@/components/ui/message';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { AgentMarkdown } from './agent-markdown';
import { AgentPicker } from './agent-picker';
import { AgentSetup, AgentWelcome, markIntroSeen } from './agent-welcome';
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
  const { agent, models, turns, running, focusRequest, setAgent, setModel, send, stop, reset } = useLocalAgentStore();
  const [agents, setAgents] = useState<LocalAgentInfo[] | undefined>();
  const [enabled, setEnabled] = useState(true);
  const [draft, setDraft] = useState('');
  const [includeSelection, setIncludeSelection] = useState(true);
  const selectionPreview = useSelectionPreview();
  const composerRef = useRef<HTMLTextAreaElement>(null);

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

  const current = agents?.find((candidate) => candidate.id === agent);
  const available = current?.available ?? false;
  const noneInstalled = agents !== undefined && !agents.some((candidate) => candidate.available);
  const name = LOCAL_AGENT_NAMES[agent];

  // Start on whichever assistant is installed, without asking.
  useEffect(() => {
    if (!agents || available || running || turns.length > 0) return;
    const installed = agents.find((candidate) => candidate.available);
    if (installed) setAgent(installed.id);
  }, [agents, available, running, turns.length, setAgent]);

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
    if (!prompt || running || !available) return;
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
      <div className="relative min-h-0 flex-1">
        {turns.length === 0 ? (
          <div className="h-full overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {noneInstalled
              ? <AgentSetup />
              : agents && <AgentWelcome hasSelection={Boolean(selectionPreview)} onPick={pickIdea} />}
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
        <InputGroup>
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
            placeholder={noneInstalled ? 'Install an assistant to start' : 'Ask for an edit, a draft or a check…'}
            aria-label={`Message ${name}`}
            disabled={!available}
            maxLength={LOCAL_AGENT_PROMPT_MAX}
            rows={2}
            className="max-h-40 min-h-12 px-2.5 text-ui md:text-ui"
          />
          <InputGroupAddon align="block-end" className="gap-1 pt-0">
            {!noneInstalled && (
              <AgentPicker agent={agent} model={models[agent]} agents={agents} running={running} onAgentChange={setAgent} onModelChange={setModel} />
            )}
            {turns.length > 0 && !running && (
              <InputGroupButton size="icon-sm" className="ml-auto text-muted-foreground hover:text-foreground" aria-label="New conversation" title="New conversation" onClick={reset}>
                <ArrowCounterClockwiseIcon className="size-3.5" />
              </InputGroupButton>
            )}
            {running ? (
              <InputGroupButton variant="secondary" size="icon-sm" className="ml-auto" aria-label="Stop" title="Stop" onClick={stop}>
                <StopIcon className="size-3.5" weight="fill" />
              </InputGroupButton>
            ) : (
              <InputGroupButton type="submit" variant="default" size="icon-sm" className={turns.length > 0 ? undefined : 'ml-auto'} aria-label="Send" title="Send (Enter)" disabled={!draft.trim() || !available}>
                <ArrowUpIcon className="size-3.5" />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  );
}

/** The person's request, with the start of the selection sent with it. */
function Request({ turn }: { turn: AgentTurn }) {
  return (
    <Message align="end">
      <MessageContent>
        <Bubble align="end" variant="secondary">
          <BubbleContent className="px-2.5 py-1.5 whitespace-pre-wrap">
            {turn.selection && <div className="mb-1 truncate border-l-2 border-line-strong pl-1.5 text-2xs text-muted-foreground">{turn.selection}</div>}
            {turn.prompt}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

/** What the agent said and did, in order, as it streams in. */
function Reply({ turn }: { turn: AgentTurn }) {
  return (
    <Message align="start">
      <MessageContent className="gap-2 px-0.5">
        {turn.items.map((item, index) => item.kind === 'text'
          ? <AgentMarkdown key={index} text={item.text} />
          : (
            <div key={item.step.id} className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground" title={item.step.error}>
              <span className="mt-px shrink-0">
                {item.step.status === 'running' && <SpinnerGapIcon className="size-3.5 animate-spin" />}
                {item.step.status === 'done' && <CheckIcon className="size-3.5" />}
                {item.step.status === 'failed' && <WarningCircleIcon className="size-3.5 text-destructive" />}
              </span>
              <span className="min-w-0 truncate">{agentStepLabel(item.step)}</span>
            </div>
          ))}
        {turn.status === 'running' && turn.items.length === 0 && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <SpinnerGapIcon className="size-3.5 animate-spin" /> Starting {LOCAL_AGENT_NAMES[turn.agent]}…
          </div>
        )}
        {turn.status === 'failed' && (
          <Bubble variant="destructive" className="max-w-full">
            <BubbleContent className="px-2.5 py-1.5 text-xs">{turn.error ?? 'The agent stopped with an error.'}</BubbleContent>
          </Bubble>
        )}
        {turn.status === 'cancelled' && <p className="text-xs text-muted-foreground">Stopped.</p>}
      </MessageContent>
    </Message>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="px-1 py-3 text-ui leading-relaxed text-muted-foreground">{children}</p>;
}

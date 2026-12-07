import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { ArrowUpIcon, NotePencilIcon, QuotesIcon, StopIcon, XIcon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  LOCAL_AGENT_NAMES,
  LOCAL_AGENT_PROMPT_MAX,
  type LocalAgentId,
  type LocalAgentInfo,
} from '@underleaf/contracts/agent/local-agent';

import { ease, press } from '@/components/detent/lib/motion';
import { Kbd } from '@/components/ui/kbd';
import { cn } from '@/lib/utils';

import { QueueList, SlashMenu, TrayThinkingStatus, type SlashAction } from './agent-composer-tray';
import { AgentHistory } from './agent-history';
import { AgentPicker } from './agent-picker';
import { CommandApprovals, CommandModeToggle } from './command-approvals';
import { desktopApp } from '@/lib/desktop-app';
import { agentStepLabel } from './agent-step-label';
import { DOCUMENT_IDEAS, SELECTION_IDEAS } from './agent-welcome';
import type { SavedChat } from './chat-history';
import type { AgentTurn, QueuedMessage } from './local-agent-store';

const MAX_LINES = 8;
const LINE_PX = 20;

/**
 * Detent-crafted Prompt Tray composer for Underleaf's Agent panel:
 * a recessed tray holding attached selection & queued request pills above,
 * a crisp elevated writing sheet in the middle (with Tab suggestion, `/`
 * quick prompts, and morphing Send/Stop key), and a sliding live thinking
 * status strip underneath while the assistant runs.
 */
export function AgentComposer({
  composerRef,
  agent,
  model,
  effort,
  agents,
  turns,
  chats,
  openChatRow,
  queue,
  queuePaused,
  running,
  available,
  noneInstalled,
  draft,
  suggestion,
  selectionPreview,
  includeSelection,
  onDraftChange,
  onIncludeSelectionChange,
  onPickAgent,
  onEffortChange,
  onOpenChat,
  onDeleteChat,
  onNewChat,
  onEditQueued,
  onRemoveQueued,
  onResumeQueue,
  onSubmit,
  sessionId,
  onStop,
}: {
  composerRef: RefObject<HTMLTextAreaElement | null>;
  agent: LocalAgentId;
  model: string;
  effort: string;
  agents: LocalAgentInfo[] | undefined;
  turns: AgentTurn[];
  chats: SavedChat[];
  openChatRow: SavedChat | undefined;
  queue: QueuedMessage[];
  queuePaused: boolean;
  running: boolean;
  available: boolean;
  noneInstalled: boolean;
  draft: string;
  suggestion: string;
  selectionPreview: string | undefined;
  includeSelection: boolean;
  onDraftChange: (value: string) => void;
  onIncludeSelectionChange: (include: boolean) => void;
  onPickAgent: (agent: LocalAgentId, model: string) => void;
  onEffortChange: (effort: string) => void;
  onOpenChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onNewChat: () => void;
  onEditQueued: (id: string, prompt: string) => void;
  onRemoveQueued: (id: string) => void;
  onResumeQueue: () => void;
  onSubmit: () => void;
  sessionId?: string;
  onStop: () => void;
}) {
  const reduce = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [clip, setClip] = useState(false);
  const name = LOCAL_AGENT_NAMES[agent];
  const hasSelectionPill = Boolean(selectionPreview && includeSelection);
  const hasShelf = hasSelectionPill || queue.length > 0;
  const canSend = Boolean(draft.trim()) && available;
  const offerTabSuggestion = Boolean(!draft && focused && suggestion && !running && turns.length > 0 && available);

  const activeTurn = running ? [...turns].reverse().find((t) => t.status === 'running') ?? turns.at(-1) : undefined;
  const trayStatus = useMemo(() => {
    if (!running || !activeTurn) return '';
    const last = activeTurn.items.at(-1);
    if (last?.kind === 'step' && last.step.status === 'running') return agentStepLabel(last.step);
    return activeTurn.items.length === 0 ? `Starting ${LOCAL_AGENT_NAMES[activeTurn.agent]}…` : 'Thinking…';
  }, [running, activeTurn]);

  const fit = useCallback(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = '0px';
    const next = Math.min(Math.max(el.scrollHeight, LINE_PX * 2 + 8), LINE_PX * MAX_LINES + 8);
    el.style.height = `${next}px`;
    const over = el.scrollHeight > LINE_PX * MAX_LINES + 10;
    setClip((current) => (current === over ? current : over));
  }, [composerRef]);

  useLayoutEffect(fit, [draft, fit]);
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [composerRef, fit]);

  const slashActions = useMemo<SlashAction[]>(() => {
    const ideas = selectionPreview ? SELECTION_IDEAS : DOCUMENT_IDEAS;
    const list: SlashAction[] = ideas.map((idea) => ({ kind: 'idea', id: idea.text, idea }));
    if (selectionPreview && !includeSelection) list.push({ kind: 'attach-selection', id: 'attach-selection' });
    if (turns.length > 0 && !running) list.push({ kind: 'new-chat', id: 'new-chat' });
    return list;
  }, [selectionPreview, includeSelection, turns.length, running]);

  const runSlashAction = (action: SlashAction | undefined) => {
    setSlashOpen(false);
    if (!action) return;
    if (action.kind === 'idea') {
      onDraftChange(action.idea.text);
      requestAnimationFrame(() => {
        const el = composerRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(action.idea.text.length, action.idea.text.length);
      });
    } else if (action.kind === 'attach-selection') {
      onIncludeSelectionChange(true);
      composerRef.current?.focus();
    } else {
      onNewChat();
      composerRef.current?.focus();
    }
  };

  const onFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSlashOpen(false);
    onSubmit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashOpen) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSlashIndex((i) => (i + 1) % slashActions.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSlashIndex((i) => (i - 1 + slashActions.length) % slashActions.length);
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        runSlashAction(slashActions[slashIndex]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSlashOpen(false);
        return;
      }
    }
    if (event.key === '/' && !draft && available) {
      event.preventDefault();
      setSlashIndex(0);
      setSlashOpen((open) => !open);
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && offerTabSuggestion) {
      event.preventDefault();
      onDraftChange(suggestion);
      return;
    }
    if (event.key === 'Escape' && running) {
      event.preventDefault();
      onStop();
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    setSlashOpen(false);
    onSubmit();
  };

  const remaining = LOCAL_AGENT_PROMPT_MAX - draft.length;
  const showCount = draft.length >= LOCAL_AGENT_PROMPT_MAX * 0.9;
  const placeholderText = noneInstalled
    ? 'Install an assistant to start'
    : running
      ? 'Queue another request…'
      : turns.length > 0
        ? `Follow up, or try “${suggestion}”`
        : 'Ask for an edit, a draft or a check…';

  return (
    <form className="relative shrink-0 px-2.5 pt-1 pb-2.5" onSubmit={onFormSubmit}>
      <CommandApprovals session={sessionId} />
      <AnimatePresence>
        {slashOpen && (
          <SlashMenu
            actions={slashActions}
            activeIndex={slashIndex}
            reduce={!!reduce}
            onHover={setSlashIndex}
            onSelect={runSlashAction}
          />
        )}
      </AnimatePresence>

      <div
        className={cn(
          'rounded-2xl bg-secondary/80 p-1 ring-1 ring-line transition-[background-color,box-shadow] duration-150 dark:bg-secondary/65',
          !available && 'opacity-70',
        )}
      >
        <div
          className="grid transition-[grid-template-rows] duration-200 ease-out"
          style={{ gridTemplateRows: hasShelf ? '1fr' : '0fr' }}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="flex flex-col gap-1 pb-1">
              {queue.length > 0 && (
                <QueueList
                  queue={queue}
                  paused={queuePaused && !running}
                  onEdit={onEditQueued}
                  onRemove={onRemoveQueued}
                  onResume={onResumeQueue}
                />
              )}
              <AnimatePresence initial={false}>
                {hasSelectionPill && (
                  <motion.div
                    key="selection-pill"
                    initial={{ opacity: 0, y: reduce ? 0 : 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: reduce ? 0 : 4 }}
                    transition={{ duration: 0.16, ease: ease.out }}
                    className="flex min-w-0 items-center gap-1.5 rounded-xl bg-background py-1 pr-1 pl-2.5 text-2xs shadow-2xs ring-1 ring-line"
                  >
                    <QuotesIcon className="size-3 shrink-0 text-brand" weight="fill" />
                    <span className="min-w-0 flex-1 truncate text-foreground">
                      <span className="text-muted-foreground">Selection · </span>
                      {selectionPreview}
                    </span>
                    <button
                      type="button"
                      onClick={() => onIncludeSelectionChange(false)}
                      aria-label="Don't send the selection"
                      title="Don't send the selection"
                      className="flex size-5 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-fill-hover hover:text-foreground"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        <div
          className={cn(
            'relative flex flex-col rounded-xl bg-background shadow-xs ring-1 transition-[box-shadow,ring-color] duration-150',
            focused ? 'ring-line-strong' : 'ring-line',
            !available && 'opacity-75',
          )}
        >
          <div className="relative px-2.5 pt-2 pb-1">
            <textarea
              ref={composerRef}
              value={draft}
              onChange={(event) => {
                const value = event.target.value;
                onDraftChange(value);
                if (slashOpen && value) setSlashOpen(false);
              }}
              onFocus={() => setFocused(true)}
              onBlur={(event) => {
                setFocused(false);
                if (!event.currentTarget.form?.contains(event.relatedTarget as Node | null)) {
                  setSlashOpen(false);
                }
              }}
              onKeyDown={onKeyDown}
              placeholder={offerTabSuggestion ? '' : placeholderText}
              aria-label={`Message ${name}`}
              disabled={!available}
              maxLength={LOCAL_AGENT_PROMPT_MAX}
              rows={2}
              className="block max-h-40 min-h-12 w-full resize-none bg-transparent text-ui leading-5 text-foreground caret-brand outline-none placeholder:text-ink-faint [scrollbar-width:none] disabled:cursor-not-allowed"
              style={
                clip
                  ? { maskImage: 'linear-gradient(180deg, transparent, #000 10px, #000 calc(100% - 8px), transparent)' }
                  : undefined
              }
            />
            {offerTabSuggestion && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-2.5 top-2 flex items-start gap-1.5 text-ui leading-5 text-ink-faint"
              >
                <span className="min-w-0 truncate">Follow up, or try “{suggestion}”</span>
                <Kbd className="mt-px shrink-0">Tab</Kbd>
              </div>
            )}
          </div>

          <div className="flex h-9 items-center gap-1 px-1.5 pb-1">
            {!noneInstalled && (
              <AgentPicker
                agent={agent}
                model={model}
                effort={effort}
                agents={agents}
                running={running}
                onPick={onPickAgent}
                onEffortChange={onEffortChange}
              />
            )}
            {!noneInstalled && desktopApp()?.agents?.approve && <CommandModeToggle />}
            {selectionPreview && !includeSelection && (
              <button
                type="button"
                onClick={() => onIncludeSelectionChange(true)}
                title="Attach current document selection"
                className="flex h-6 shrink-0 items-center gap-1 rounded-full bg-secondary px-2 text-2xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
              >
                <QuotesIcon className="size-3 text-brand" />
                <span>Selection</span>
              </button>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-0.5">
              {showCount && (
                <span
                  className={cn(
                    'dt-tnum pr-1 text-2xs',
                    remaining <= 100 ? 'text-destructive' : 'text-ink-faint',
                  )}
                  aria-live="polite"
                >
                  {remaining} left
                </span>
              )}
              <AgentHistory
                chats={chats}
                current={openChatRow}
                disabled={running}
                onOpen={onOpenChat}
                onDelete={onDeleteChat}
              />
              {turns.length > 0 && !running && (
                <motion.button
                  type="button"
                  whileTap={press}
                  onClick={onNewChat}
                  aria-label="New chat"
                  title="New chat"
                  className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <NotePencilIcon className="size-3.5" />
                </motion.button>
              )}
              {running && !draft.trim() ? (
                <motion.button
                  type="button"
                  whileTap={press}
                  onClick={onStop}
                  aria-label="Stop"
                  title="Stop (Esc)"
                  className="relative ml-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <span
                    aria-hidden
                    className="absolute -inset-0.5 animate-spin rounded-full border-2 border-transparent border-t-brand [animation-duration:1.1s]"
                  />
                  <StopIcon className="size-3" weight="fill" />
                </motion.button>
              ) : (
                <motion.button
                  type="submit"
                  whileTap={canSend ? press : undefined}
                  disabled={!canSend}
                  aria-label={running ? 'Add to the queue' : 'Send'}
                  title={running ? 'Add to the queue (Enter)' : 'Send (Enter)'}
                  className={cn(
                    'ml-0.5 flex size-7 shrink-0 items-center justify-center rounded-full outline-none transition-[background-color,color,transform,opacity] duration-150 focus-visible:ring-2 focus-visible:ring-ring/40',
                    canSend
                      ? 'bg-primary text-primary-foreground shadow-xs hover:opacity-90'
                      : 'cursor-default bg-secondary text-ink-faint',
                  )}
                >
                  <ArrowUpIcon className="size-3.5" />
                </motion.button>
              )}
            </div>
          </div>
        </div>

        <div
          className="grid transition-[grid-template-rows] duration-200 ease-out"
          style={{ gridTemplateRows: running ? '1fr' : '0fr' }}
        >
          <div className="min-h-0 overflow-hidden">
            {running && activeTurn && (
              <TrayThinkingStatus
                startedAt={activeTurn.startedAt}
                status={trayStatus}
                reduce={!!reduce}
              />
            )}
          </div>
        </div>
      </div>
    </form>
  );
}

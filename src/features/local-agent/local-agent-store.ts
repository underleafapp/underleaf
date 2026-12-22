import { threadInstructions } from './comment-request';
import { create } from 'zustand';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_EFFORT_ID, LOCAL_AGENT_IDS, LOCAL_AGENT_MODEL_ID, type LocalAgentEvent, type LocalAgentId, type LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

import { chatFilePath, chatTitle, MAX_SOURCES, newestFirst, parseChatExtras, parseChatFile, parseSources, replayContext, toChatFile, type ChatFileExtras, type SavedChat } from './chat-history';
import { modelKey, useEnabledAgents } from './enabled-agents';
import { desktopApp, type AgentAttachment } from '@/lib/desktop-app';
import { runLocalAgent } from './local-agent-client';
import { getDocumentBridge, settledDocument } from './document-bridge';
import { keepable, OutsideRecorder, type BlockChange, type BlockNode, type OrderChange, type SettingsChange, type TurnReview } from './turn-changes';
import { decideTurn, endQuickEdit, type QuickEditResult } from './turn-decisions';
import { onOutsideChange } from '@/features/desktop-editor/apply-outside';

const AGENT_KEY = 'underleaf:local-agent';
const MODELS_KEY = 'underleaf:local-agent-models';
const EFFORTS_KEY = 'underleaf:local-agent-efforts';

type AgentModels = Record<LocalAgentId, string>;

export interface AgentStep {
  id: string;
  name: string;
  action?: string;
  status: 'running' | 'done' | 'failed';
  error?: string;
}

/** A file attached to a request, as the conversation shows it. */
export interface TurnAttachment {
  name: string;
  kind: 'image' | 'file';
  /** Relative to the document's folder (images are shown from there). */
  url?: string;
}

export type AgentTurnItem = { kind: 'text'; text: string } | { kind: 'step'; step: AgentStep };

/** One request and what the agent did with it. */
export interface AgentTurn {
  id: string;
  agent: LocalAgentId;
  prompt: string;
  /** The start of the selection sent with the request. */
  selection?: string;
  /** Files attached to the request. */
  attachments?: TurnAttachment[];
  items: AgentTurnItem[];
  status: 'running' | 'done' | 'failed' | 'cancelled';
  error?: string;
  /** When the request was sent and when it settled (ms since the epoch). */
  startedAt?: number;
  endedAt?: number;
  /** The blocks this turn changed, for Accept and Undo. Absent when it changed nothing (or too much to keep). */
  changes?: BlockChange[];
  /** The block order the turn changed, and the title and settings it changed. */
  order?: OrderChange;
  settings?: SettingsChange;
  review?: TurnReview;
  /** What the person decided for each change on its own, by block id (and `SETTINGS_CHANGE`). */
  decided?: Record<string, 'kept' | 'undone'>;
  /** Why the turn cannot be undone here, or what an undo left alone. */
  reviewNote?: string;
}

/** A message sent while the agent was busy, waiting its turn. */
export interface QueuedMessage {
  id: string;
  sessionId: string;
  prompt: string;
  selection?: NonNullable<LocalAgentRunRequest['selection']>;
  attachments?: AgentAttachment[];
  threadId?: string;
}

/** Fold one event from the run stream into its turn. */
export function applyAgentEvent(turn: AgentTurn, event: LocalAgentEvent, now: number = Date.now()): AgentTurn {
  switch (event.type) {
    case 'text':
      return { ...turn, items: [...turn.items, { kind: 'text', text: event.text }] };
    case 'tool':
      return { ...turn, items: [...turn.items, { kind: 'step', step: { id: event.id, name: event.name, ...(event.action ? { action: event.action } : {}), status: 'running' } }] };
    case 'tool-result':
      return {
        ...turn,
        items: turn.items.map((item) => item.kind === 'step' && item.step.id === event.id
          ? { kind: 'step', step: { ...item.step, status: event.ok ? 'done' : 'failed', ...(event.error ? { error: event.error } : {}) } }
          : item),
      };
    case 'done': {
      const status = event.cancelled ? 'cancelled' : event.ok ? 'done' : 'failed';
      // A step still running when the turn ends never finished.
      const items = turn.items.map((item): AgentTurnItem => item.kind === 'step' && item.step.status === 'running' ? { kind: 'step', step: { ...item.step, status: event.ok ? 'done' : 'failed' } } : item);
      return { ...turn, items, status, endedAt: now, ...(event.error ? { error: event.error } : {}) };
    }
    default:
      return turn;
  }
}

interface LocalAgentState {
  agent: LocalAgentId;
  /** The model picked for each agent (`default` for its own setting). */
  models: AgentModels;
  /** The thinking effort picked for each agent (Codex only). */
  efforts: AgentModels;
  /** The editor session the conversation belongs to; another file starts a new one. */
  liveSessionId?: string;
  /** The agent's conversation id, sent back so a follow-up keeps its context. */
  resume?: string;
  turns: AgentTurn[];
  /** The open conversation's id, name and start; it is saved under these beside the document. */
  chatId: string;
  chatCreatedAt: number;
  /** The document's other saved conversations, newest first. */
  chats: SavedChat[];
  /** True while the open conversation was reopened from the saved list and the agent has not answered in it yet. */
  restored: boolean;
  /** The open conversation came from a file the app did not write: it is never replayed to the agent. */
  foreign: boolean;
  /** What the document's chats file holds that this version doesn't show, written back on each save. */
  chatExtras?: ChatFileExtras;
  /** The chats file is there but couldn't be read (too large, damaged): it is never written over. */
  chatsLocked?: boolean;
  /** Messages waiting for the agent, in the order they will run. */
  queue: QueuedMessage[];
  /** Stopping a run holds the queue until the person resumes it. */
  queuePaused: boolean;
  running: boolean;
  controller?: AbortController;
  /** Bumped to ask the composer to take focus. */
  focusRequest: number;
  /** Folders the person added to the open document as the agent's sources (saved with its chats). */
  sources: string[];
  addSource(path: string): void;
  removeSource(path: string): void;
  setAgent(agent: LocalAgentId): void;
  /** Takes effect from the next request; the conversation carries on. */
  setModel(model: string): void;
  setEffort(effort: string): void;
  send(input: Pick<LocalAgentRunRequest, 'sessionId' | 'prompt' | 'selection'> & { attachments?: AgentAttachment[]; threadId?: string }): Promise<void>;
  stop(): void;
  editQueued(id: string, prompt: string): void;
  removeQueued(id: string): void;
  resumeQueue(): void;
  /** Shows an edit made without the agent's tools (a quick edit from the selection) as a request in the conversation. */
  addQuickEdit(sessionId: string, prompt: string, selection?: string): Promise<string | undefined>;
  /** Ends it: with what it changed on the page, or with why it did not. */
  finishQuickEdit(id: string, result: QuickEditResult): void;
  /** Keeps what the turn changed. */
  acceptTurn(id: string): void;
  /** Rolls the turn's changes back on the page as it is now. */
  undoTurn(id: string): void;
  /** Keeps or rolls back one change of a turn: a block's, or the settings' (`SETTINGS_CHANGE`). */
  decideChange(id: string, change: string, undo: boolean): void;
  /** Loads the document's saved conversations when the panel opens on a file. */
  openSession(sessionId: string): Promise<void>;
  /** Reopens a saved conversation to read or carry on. */
  openChat(id: string): void;
  deleteChat(id: string): void;
  /** Starts a fresh conversation; the one that was open stays in the list. */
  reset(): void;
  focusPrompt?: string;
  requestFocus(prompt?: string): void;
}

function storedAgent(): LocalAgentId {
  try {
    const stored = window.localStorage.getItem(AGENT_KEY);
    return LOCAL_AGENT_IDS.find((id) => id === stored) ?? 'claude';
  } catch {
    return 'claude';
  }
}

/** The picks remembered per agent. The server passes on only what the agent lists, so a stale one falls back to its default. */
function storedPicks(key: string, shape: RegExp): AgentModels {
  const picks = Object.fromEntries(LOCAL_AGENT_IDS.map((id) => [id, LOCAL_AGENT_DEFAULT_MODEL])) as AgentModels;
  try {
    const stored = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    for (const id of LOCAL_AGENT_IDS) {
      const value = stored[id];
      if (typeof value === 'string' && shape.test(value)) picks[id] = value;
    }
  } catch { /* defaults */ }
  return picks;
}

function remember(key: string, picks: AgentModels) {
  try { window.localStorage.setItem(key, JSON.stringify(picks)); } catch { /* remembered for this visit only */ }
}

let queued = 0;

/** How long a burst of events from the agent is gathered before the conversation is drawn again. */
const EVENT_BATCH_MS = 50;

/** The open conversation as it is saved, or nothing before the first request. */
export function currentChat(state: LocalAgentState): SavedChat | undefined {
  const first = state.turns[0];
  if (!first) return undefined;
  const last = state.turns[state.turns.length - 1]!;
  return {
    id: state.chatId, title: chatTitle(first.prompt), agent: state.agent,
    ...(state.resume ? { resume: state.resume } : {}),
    ...(state.foreign ? { foreign: true as const } : {}),
    createdAt: state.chatCreatedAt, updatedAt: last.endedAt ?? last.startedAt ?? Date.now(), turns: state.turns,
  };
}

let saving: Promise<void> = Promise.resolve();

/** Writes the conversations beside the document (the desktop app only). Writes go one at a time, in order. */
function persist(state: LocalAgentState): void {
  const editor = desktopApp()?.editor;
  const path = state.liveSessionId ? chatFilePath(state.liveSessionId) : undefined;
  if (!editor?.saveChats || !path || state.chatsLocked) return;
  const current = currentChat(state);
  const file = toChatFile(current ? [current, ...state.chats] : state.chats, state.sources, state.chatExtras);
  saving = saving.then(() => editor.saveChats(path, file)).catch(() => { /* the conversation stays on the page; the next change tries again */ });
}

function freshChat(): Pick<LocalAgentState, 'chatId' | 'chatCreatedAt' | 'restored' | 'foreign'> {
  return { chatId: crypto.randomUUID(), chatCreatedAt: Date.now(), restored: false, foreign: false };
}

/** The saved list with the open conversation put away in it. */
function archived(state: LocalAgentState): SavedChat[] {
  const current = currentChat(state);
  return newestFirst(current ? [current, ...state.chats.filter((chat) => chat.id !== current.id)] : state.chats);
}

type StoreSet = (partial: Partial<LocalAgentState> | ((state: LocalAgentState) => Partial<LocalAgentState>)) => void;

/** Run the queued messages one after another until it is empty, or paused by a stop. */
async function drain(set: StoreSet, get: () => LocalAgentState): Promise<void> {
  if (get().running) return;
  set({ running: true });
  try {
    for (;;) {
      const { queue, queuePaused } = get();
      const next = queue[0];
      if (!next || queuePaused) return;
      set({ queue: queue.slice(1) });
      await runMessage(next, set, get);
    }
  } finally {
    set({ running: false, controller: undefined });
  }
}

async function runMessage({ sessionId, prompt, threadId, selection, attachments = [] }: QueuedMessage, set: StoreSet, get: () => LocalAgentState): Promise<void> {
  if (get().liveSessionId !== sessionId) set({ liveSessionId: sessionId, resume: undefined, turns: [], chats: [], sources: [], chatExtras: undefined, chatsLocked: false, ...freshChat() });
  const { agent, resume, models, efforts, restored, sources } = get();
  const material = {
    ...(attachments.length > 0 ? { attachments: attachments.map(({ path, name }) => ({ path, name })) } : {}),
    ...(sources.length > 0 ? { sources } : {}),
  };
  // A model hidden in Settings is not sent, even if it was picked earlier.
  const hidden = models[agent] && useEnabledAgents.getState().modelsOff.includes(modelKey(agent, models[agent]));
  const model = hidden ? LOCAL_AGENT_DEFAULT_MODEL : models[agent];
  const effort = hidden ? LOCAL_AGENT_DEFAULT_MODEL : efforts[agent];
  // A reopened conversation the agent cannot pick back up is replayed to it as text.
  const replay = restored && !get().foreign ? replayContext(get().turns) : '';
  const controller = new AbortController();
  const id = crypto.randomUUID();
  // Only what arrives from outside the editor while the turn runs is the agent's: what the person types meanwhile is not.
  const recorder = new OutsideRecorder();
  const stopRecording = onOutsideChange((change) => recorder.add(change.before as readonly BlockNode[], change.after as readonly BlockNode[], change.metaBefore, change.metaAfter));
  const shown = attachments.map(({ name, kind, url }): TurnAttachment => ({ name, kind, url }));
  const turn: AgentTurn = {
    id, agent, prompt,
    ...(selection?.text.trim() ? { selection: selection.text.trim().slice(0, 140) } : {}),
    ...(shown.length > 0 ? { attachments: shown } : {}),
    items: [], status: 'running', startedAt: Date.now(),
  };
  set((state) => ({ turns: [...state.turns, turn], controller, restored: false }));
  persist(get());
  // Events are folded in together, at most every EVENT_BATCH_MS: an agent can stream thousands of messages a
  // second, and one store update (and render) for each would freeze the window.
  let pending: LocalAgentEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (pending.length === 0) return;
    const events = pending;
    pending = [];
    set((state) => ({ turns: state.turns.map((candidate) => candidate.id === id && candidate.status === 'running' ? events.reduce((turn, event) => turn.status === 'running' ? applyAgentEvent(turn, event) : turn, candidate) : candidate) }));
  };
  const update = (event: LocalAgentEvent) => {
    if (event.type === 'session') { set({ resume: event.id }); return; }
    pending.push(event);
    if (event.type === 'done') {
      clearTimeout(timer);
      timer = undefined;
      flush();
      persist(get());
      return;
    }
    // The first event of a burst shows at once, the rest with the next batch.
    if (timer !== undefined) return;
    flush();
    timer = setTimeout(() => { timer = undefined; flush(); }, EVENT_BATCH_MS);
  };
  /** One run. With `holdFailure`, a failure before the agent said or did anything is returned instead of shown. */
  const attempt = async (resumeId: string | undefined, prefix: string, holdFailure: boolean): Promise<LocalAgentEvent | undefined> => {
    let produced = false;
    let held: LocalAgentEvent | undefined;
    await runLocalAgent({ agent, sessionId, prompt: prefix + (threadId ? threadInstructions(threadId) : "") + prompt, ...(model !== LOCAL_AGENT_DEFAULT_MODEL ? { model } : {}), ...(effort !== LOCAL_AGENT_DEFAULT_MODEL ? { effort } : {}), ...(resumeId ? { resume: resumeId } : {}), ...(selection ? { selection } : {}), ...material }, (event) => {
      if (event.type === 'text' || event.type === 'tool') produced = true;
      if (event.type === 'done' && !event.ok && !event.cancelled && !produced && holdFailure) { held = event; return; }
      update(event);
    }, controller.signal);
    return held;
  };
  try {
    // Reopened with the agent's own thread id: try it first, and fall back to the replay if the agent has forgotten it.
    const failure = await attempt(resume, resume ? '' : replay, Boolean(restored && resume && replay));
    if (failure) {
      set({ resume: undefined });
      const retry = await attempt(undefined, replay, false);
      if (retry) update(retry);
    }
    // A stream cut short without a `done` (the editor server stopped).
    update({ type: 'done', ok: false, error: 'The connection to the editor closed before the agent finished.' });
  } catch (error) {
    update(controller.signal.aborted
      ? { type: 'done', ok: false, cancelled: true }
      : { type: 'done', ok: false, error: error instanceof Error ? error.message : String(error) });
  }
  try {
    await settledDocument();
  } finally {
    stopRecording();
  }
  recordChanges(id, recorder, set, get);
}

/** Notes what the turn changed on the page, once the agent's last write has arrived. */
function recordChanges(id: string, recorder: OutsideRecorder, set: StoreSet, get: () => LocalAgentState): void {
  const changes = recorder.changes();
  const order = recorder.order();
  const settings = recorder.settings();
  if (changes.length === 0 && !order && !settings) return;
  const kept = keepable(changes);
  set((state) => ({
    turns: state.turns.map((turn) => turn.id !== id ? turn : kept
      ? { ...turn, changes, ...(order ? { order } : {}), ...(settings ? { settings } : {}), review: 'pending' }
      : { ...turn, reviewNote: 'This turn changed too much to undo here. Restore an earlier version from History.' }),
  }));
  persist(get());
}

/** Keeps or rolls back one change of a turn, or everything in it still open. */
function decide(id: string, only: string | undefined, undo: boolean, set: StoreSet, get: () => LocalAgentState): void {
  const turn = get().turns.find((candidate) => candidate.id === id);
  const settled = turn && decideTurn(turn, only, undo, getDocumentBridge());
  if (!settled) return;
  set((state) => ({ turns: state.turns.map((candidate) => candidate.id === id ? { ...candidate, ...settled } : candidate) }));
  persist(get());
}

/**
 * The agent panel's conversation. It lives outside the panel so a run keeps
 * going while another tab is open. Conversations are saved beside the
 * document (the desktop app), so they can be reopened later and travel with
 * the file; the document's history records every change the agents make.
 */
export const useLocalAgentStore = create<LocalAgentState>((set, get) => ({
  agent: storedAgent(),
  models: storedPicks(MODELS_KEY, LOCAL_AGENT_MODEL_ID),
  efforts: storedPicks(EFFORTS_KEY, LOCAL_AGENT_EFFORT_ID),
  turns: [],
  chats: [],
  ...freshChat(),
  queue: [],
  queuePaused: false,
  running: false,
  focusRequest: 0,
  sources: [],
  addSource(path) {
    const { sources } = get();
    if (!path || sources.includes(path) || sources.length >= MAX_SOURCES) return;
    set({ sources: [...sources, path] });
    persist(get());
  },
  removeSource(path) {
    set((state) => ({ sources: state.sources.filter((source) => source !== path) }));
    persist(get());
  },
  setAgent(agent) {
    if (get().running || agent === get().agent) return;
    try { window.localStorage.setItem(AGENT_KEY, agent); } catch { /* remembered for this visit only */ }
    // Each agent has its own conversation; switching starts a new one.
    set({ agent, resume: undefined, turns: [], queue: [], queuePaused: false, ...freshChat(), chats: archived(get()) });
  },
  setModel(model) {
    const { agent, models, efforts } = get();
    if (!LOCAL_AGENT_MODEL_ID.test(model)) return;
    // Each model takes its own thinking levels, so a new model starts on its default.
    const nextModels = { ...models, [agent]: model };
    const nextEfforts = { ...efforts, [agent]: LOCAL_AGENT_DEFAULT_MODEL };
    remember(MODELS_KEY, nextModels);
    remember(EFFORTS_KEY, nextEfforts);
    set({ models: nextModels, efforts: nextEfforts });
  },
  setEffort(effort) {
    const { agent, efforts } = get();
    if (!LOCAL_AGENT_EFFORT_ID.test(effort)) return;
    const next = { ...efforts, [agent]: effort };
    remember(EFFORTS_KEY, next);
    set({ efforts: next });
  },
  async send({ sessionId, prompt, selection, attachments, threadId }) {
    const message: QueuedMessage = { id: `q${++queued}`, sessionId, prompt, ...(threadId ? { threadId } : {}), ...(selection ? { selection } : {}), ...(attachments?.length ? { attachments } : {}) };
    // Another file's leftovers never run on this one.
    const stale = !get().running && get().queue.some((queued) => queued.sessionId !== sessionId);
    set((state) => ({ queue: [...(stale ? [] : state.queue), message], queuePaused: false }));
    await drain(set, get);
  },
  stop() {
    // What was waiting stays waiting: stopping one request is not cancelling the rest.
    set((state) => ({ queuePaused: state.queue.length > 0 }));
    get().controller?.abort();
  },
  editQueued(id, prompt) {
    const text = prompt.trim();
    if (!text) return;
    set((state) => ({ queue: state.queue.map((queued) => queued.id === id ? { ...queued, prompt: text } : queued) }));
  },
  removeQueued(id) {
    set((state) => ({ queue: state.queue.filter((queued) => queued.id !== id) }));
  },
  resumeQueue() {
    set({ queuePaused: false });
    void drain(set, get);
  },
  async addQuickEdit(sessionId, prompt, selection) {
    await get().openSession(sessionId);
    if (get().liveSessionId !== sessionId) return undefined;
    const id = crypto.randomUUID();
    const turn: AgentTurn = { id, agent: get().agent, prompt, items: [], status: 'running', startedAt: Date.now(), ...(selection?.trim() ? { selection: selection.trim().slice(0, 140) } : {}) };
    set((state) => ({ turns: [...state.turns, turn] }));
    return id;
  },
  finishQuickEdit(id, result) {
    set((state) => ({ turns: state.turns.map((turn) => turn.id === id ? endQuickEdit(turn, result) : turn) }));
    persist(get());
  },
  acceptTurn(id) {
    decide(id, undefined, false, set, get);
  },
  undoTurn(id) {
    decide(id, undefined, true, set, get);
  },
  decideChange(id, change, undo) {
    decide(id, change, undo, set, get);
  },
  async openSession(sessionId) {
    if (get().liveSessionId === sessionId || get().running) return;
    set({ liveSessionId: sessionId, resume: undefined, turns: [], chats: [], sources: [], chatExtras: undefined, chatsLocked: false, queue: [], queuePaused: false, ...freshChat() });
    const path = chatFilePath(sessionId);
    const editor = desktopApp()?.editor;
    if (!path || !editor?.chats) return;
    let saved: SavedChat[] = [];
    let sources: string[] = [];
    let extras: ChatFileExtras | undefined;
    let locked = false;
    try {
      const file = await editor.chats(path);
      saved = parseChatFile(file);
      sources = parseSources(file);
      extras = parseChatExtras(file);
    } catch {
      // The file is there but can't be read: show none, and never write over it.
      locked = true;
    }
    // Another file may have been opened while this one loaded.
    if (get().liveSessionId === sessionId) {
      set((state) => ({ chats: [...state.chats, ...saved.filter((chat) => chat.id !== state.chatId)], sources: [...new Set([...state.sources, ...sources])].slice(0, MAX_SOURCES), chatExtras: extras, chatsLocked: locked }));
    }
  },
  openChat(id) {
    const state = get();
    if (state.running) return;
    const chat = state.chats.find((candidate) => candidate.id === id);
    if (!chat) return;
    set({
      agent: chat.agent, resume: chat.foreign ? undefined : chat.resume, turns: chat.turns, chatId: chat.id, chatCreatedAt: chat.createdAt, restored: true, foreign: Boolean(chat.foreign),
      queue: [], queuePaused: false,
      chats: newestFirst([...archived(state), ].filter((other) => other.id !== chat.id)),
    });
  },
  deleteChat(id) {
    const state = get();
    if (id === state.chatId) {
      if (state.running) return;
      set({ resume: undefined, turns: [], queue: [], queuePaused: false, ...freshChat() });
    } else {
      set({ chats: state.chats.filter((chat) => chat.id !== id) });
    }
    persist(get());
  },
  reset() {
    if (get().running) return;
    set({ resume: undefined, turns: [], queue: [], queuePaused: false, ...freshChat(), chats: archived(get()) });
  },
  requestFocus(prompt) {
    set((state) => ({ focusRequest: state.focusRequest + 1, focusPrompt: prompt }));
  },
}));

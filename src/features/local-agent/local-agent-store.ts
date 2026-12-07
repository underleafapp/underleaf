import { create } from 'zustand';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_EFFORT_ID, LOCAL_AGENT_IDS, LOCAL_AGENT_MODEL_ID, type LocalAgentEvent, type LocalAgentId, type LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

import { runLocalAgent } from './local-agent-client';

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

export type AgentTurnItem = { kind: 'text'; text: string } | { kind: 'step'; step: AgentStep };

/** One request and what the agent did with it. */
export interface AgentTurn {
  id: string;
  agent: LocalAgentId;
  prompt: string;
  /** The start of the selection sent with the request. */
  selection?: string;
  items: AgentTurnItem[];
  status: 'running' | 'done' | 'failed' | 'cancelled';
  error?: string;
  /** When the request was sent and when it settled (ms since the epoch). */
  startedAt?: number;
  endedAt?: number;
}

/** A message sent while the agent was busy, waiting its turn. */
export interface QueuedMessage {
  id: string;
  sessionId: string;
  prompt: string;
  selection?: NonNullable<LocalAgentRunRequest['selection']>;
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
  /** Messages waiting for the agent, in the order they will run. */
  queue: QueuedMessage[];
  /** Stopping a run holds the queue until the person resumes it. */
  queuePaused: boolean;
  running: boolean;
  controller?: AbortController;
  /** Bumped to ask the composer to take focus. */
  focusRequest: number;
  setAgent(agent: LocalAgentId): void;
  /** Takes effect from the next request; the conversation carries on. */
  setModel(model: string): void;
  setEffort(effort: string): void;
  send(input: Pick<LocalAgentRunRequest, 'sessionId' | 'prompt' | 'selection'>): Promise<void>;
  stop(): void;
  editQueued(id: string, prompt: string): void;
  removeQueued(id: string): void;
  resumeQueue(): void;
  reset(): void;
  requestFocus(): void;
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

async function runMessage({ sessionId, prompt, selection }: QueuedMessage, set: StoreSet, get: () => LocalAgentState): Promise<void> {
  if (get().liveSessionId !== sessionId) set({ liveSessionId: sessionId, resume: undefined, turns: [] });
  const { agent, resume, models, efforts } = get();
  const model = models[agent];
  const effort = efforts[agent];
  const controller = new AbortController();
  const id = crypto.randomUUID();
  const turn: AgentTurn = { id, agent, prompt, ...(selection?.text.trim() ? { selection: selection.text.trim().slice(0, 140) } : {}), items: [], status: 'running', startedAt: Date.now() };
  set((state) => ({ turns: [...state.turns, turn], controller }));
  const update = (event: LocalAgentEvent) => {
    if (event.type === 'session') { set({ resume: event.id }); return; }
    set((state) => ({ turns: state.turns.map((candidate) => candidate.id === id && candidate.status === 'running' ? applyAgentEvent(candidate, event) : candidate) }));
  };
  try {
    await runLocalAgent({ agent, sessionId, prompt, ...(model !== LOCAL_AGENT_DEFAULT_MODEL ? { model } : {}), ...(effort !== LOCAL_AGENT_DEFAULT_MODEL ? { effort } : {}), ...(resume ? { resume } : {}), ...(selection ? { selection } : {}) }, update, controller.signal);
    // A stream cut short without a `done` (the editor server stopped).
    update({ type: 'done', ok: false, error: 'The connection to the editor closed before the agent finished.' });
  } catch (error) {
    update(controller.signal.aborted
      ? { type: 'done', ok: false, cancelled: true }
      : { type: 'done', ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * The agent panel's conversation. It lives outside the panel so a run keeps
 * going while another tab is open. Nothing is stored: the agents keep their
 * own transcripts, and the document's history records every change they make.
 */
export const useLocalAgentStore = create<LocalAgentState>((set, get) => ({
  agent: storedAgent(),
  models: storedPicks(MODELS_KEY, LOCAL_AGENT_MODEL_ID),
  efforts: storedPicks(EFFORTS_KEY, LOCAL_AGENT_EFFORT_ID),
  turns: [],
  queue: [],
  queuePaused: false,
  running: false,
  focusRequest: 0,
  setAgent(agent) {
    if (get().running || agent === get().agent) return;
    try { window.localStorage.setItem(AGENT_KEY, agent); } catch { /* remembered for this visit only */ }
    // Each agent has its own conversation; switching starts a new one.
    set({ agent, resume: undefined, turns: [], queue: [], queuePaused: false });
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
  async send({ sessionId, prompt, selection }) {
    const message: QueuedMessage = { id: `q${++queued}`, sessionId, prompt, ...(selection ? { selection } : {}) };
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
  reset() {
    if (get().running) return;
    set({ resume: undefined, turns: [], queue: [], queuePaused: false });
  },
  requestFocus() {
    set((state) => ({ focusRequest: state.focusRequest + 1 }));
  },
}));

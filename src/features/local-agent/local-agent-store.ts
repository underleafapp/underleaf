import { create } from 'zustand';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_IDS, isLocalAgentModel, type LocalAgentEvent, type LocalAgentId, type LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

import { runLocalAgent } from './local-agent-client';

const AGENT_KEY = 'underleaf:local-agent';
const MODELS_KEY = 'underleaf:local-agent-models';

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
}

/** Fold one event from the run stream into its turn. */
export function applyAgentEvent(turn: AgentTurn, event: LocalAgentEvent): AgentTurn {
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
      return { ...turn, items, status, ...(event.error ? { error: event.error } : {}) };
    }
    default:
      return turn;
  }
}

interface LocalAgentState {
  agent: LocalAgentId;
  /** The model (or thinking effort) picked for each agent. */
  models: AgentModels;
  /** The editor session the conversation belongs to; another file starts a new one. */
  liveSessionId?: string;
  /** The agent's conversation id, sent back so a follow-up keeps its context. */
  resume?: string;
  turns: AgentTurn[];
  running: boolean;
  controller?: AbortController;
  /** Bumped to ask the composer to take focus. */
  focusRequest: number;
  setAgent(agent: LocalAgentId): void;
  /** Takes effect from the next request; the conversation carries on. */
  setModel(model: string): void;
  send(input: Pick<LocalAgentRunRequest, 'sessionId' | 'prompt' | 'selection'>): Promise<void>;
  stop(): void;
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

function storedModels(): AgentModels {
  const models = Object.fromEntries(LOCAL_AGENT_IDS.map((id) => [id, LOCAL_AGENT_DEFAULT_MODEL])) as AgentModels;
  try {
    const stored = JSON.parse(window.localStorage.getItem(MODELS_KEY) ?? '{}') as Record<string, unknown>;
    for (const id of LOCAL_AGENT_IDS) {
      const value = stored[id];
      if (typeof value === 'string' && isLocalAgentModel(id, value)) models[id] = value;
    }
  } catch { /* defaults */ }
  return models;
}

/**
 * The agent panel's conversation. It lives outside the panel so a run keeps
 * going while another tab is open. Nothing is stored: the agents keep their
 * own transcripts, and the document's history records every change they make.
 */
export const useLocalAgentStore = create<LocalAgentState>((set, get) => ({
  agent: storedAgent(),
  models: storedModels(),
  turns: [],
  running: false,
  focusRequest: 0,
  setAgent(agent) {
    if (get().running || agent === get().agent) return;
    try { window.localStorage.setItem(AGENT_KEY, agent); } catch { /* remembered for this visit only */ }
    // Each agent has its own conversation; switching starts a new one.
    set({ agent, resume: undefined, turns: [] });
  },
  setModel(model) {
    const { agent, models } = get();
    if (!isLocalAgentModel(agent, model)) return;
    const next = { ...models, [agent]: model };
    try { window.localStorage.setItem(MODELS_KEY, JSON.stringify(next)); } catch { /* remembered for this visit only */ }
    set({ models: next });
  },
  async send({ sessionId, prompt, selection }) {
    if (get().running) return;
    if (get().liveSessionId !== sessionId) set({ liveSessionId: sessionId, resume: undefined, turns: [] });
    const { agent, resume, models } = get();
    const model = models[agent];
    const controller = new AbortController();
    const id = crypto.randomUUID();
    const turn: AgentTurn = { id, agent, prompt, ...(selection?.text.trim() ? { selection: selection.text.trim().slice(0, 140) } : {}), items: [], status: 'running' };
    set((state) => ({ turns: [...state.turns, turn], running: true, controller }));
    const update = (event: LocalAgentEvent) => {
      if (event.type === 'session') { set({ resume: event.id }); return; }
      set((state) => ({ turns: state.turns.map((candidate) => candidate.id === id && candidate.status === 'running' ? applyAgentEvent(candidate, event) : candidate) }));
    };
    try {
      await runLocalAgent({ agent, sessionId, prompt, ...(model !== LOCAL_AGENT_DEFAULT_MODEL ? { model } : {}), ...(resume ? { resume } : {}), ...(selection ? { selection } : {}) }, update, controller.signal);
      // A stream cut short without a `done` (the editor server stopped).
      update({ type: 'done', ok: false, error: 'The connection to the editor closed before the agent finished.' });
    } catch (error) {
      update(controller.signal.aborted
        ? { type: 'done', ok: false, cancelled: true }
        : { type: 'done', ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      set({ running: false, controller: undefined });
    }
  },
  stop() {
    get().controller?.abort();
  },
  reset() {
    if (get().running) return;
    set({ resume: undefined, turns: [] });
  },
  requestFocus() {
    set((state) => ({ focusRequest: state.focusRequest + 1 }));
  },
}));

import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_IDS, type LocalAgentId } from '@underleaf/contracts/agent/local-agent';

const AGENT_KEY = 'underleaf:local-agent';
export const MODELS_KEY = 'underleaf:local-agent-models';
export const EFFORTS_KEY = 'underleaf:local-agent-efforts';

export type AgentModels = Record<LocalAgentId, string>;

/** The assistant picked before, if any. */
export function pickedAgent(): LocalAgentId | undefined {
  try {
    const stored = window.localStorage.getItem(AGENT_KEY);
    return LOCAL_AGENT_IDS.find((id) => id === stored);
  } catch {
    return undefined;
  }
}

/** The assistant used last. */
export function storedAgent(): LocalAgentId {
  return pickedAgent() ?? 'claude';
}

/** The picks remembered per agent. The server passes on only what the agent lists, so a stale one falls back to its default. */
export function storedPicks(key: string, shape: RegExp): AgentModels {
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

export function remember(key: string, picks: AgentModels) {
  try { window.localStorage.setItem(key, JSON.stringify(picks)); } catch { /* remembered for this visit only */ }
}

export function rememberAgent(agent: LocalAgentId) {
  try { window.localStorage.setItem(AGENT_KEY, agent); } catch { /* remembered for this visit only */ }
}

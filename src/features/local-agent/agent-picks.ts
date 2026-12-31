import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_IDS, type LocalAgentId } from '@underleaf/contracts/agent/local-agent';
import { readStorage, readStorageJson, writeStorage, writeStorageJson } from '@/lib/storage';

const AGENT_KEY = 'underleaf:local-agent';
export const MODELS_KEY = 'underleaf:local-agent-models';
export const EFFORTS_KEY = 'underleaf:local-agent-efforts';

export type AgentModels = Record<LocalAgentId, string>;

/** The assistant picked before, if any. */
export function pickedAgent(): LocalAgentId | undefined {
  const stored = readStorage(AGENT_KEY);
  return LOCAL_AGENT_IDS.find((id) => id === stored);
}

/** The assistant used last. */
export function storedAgent(): LocalAgentId {
  return pickedAgent() ?? 'claude';
}

/** The picks remembered per agent. The server passes on only what the agent lists, so a stale one falls back to its default. */
export function storedPicks(key: string, shape: RegExp): AgentModels {
  const picks = Object.fromEntries(LOCAL_AGENT_IDS.map((id) => [id, LOCAL_AGENT_DEFAULT_MODEL])) as AgentModels;
  const stored = readStorageJson(key);
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const record = stored as Record<string, unknown>;
    for (const id of LOCAL_AGENT_IDS) {
      const value = record[id];
      if (typeof value === 'string' && shape.test(value)) picks[id] = value;
    }
  }
  return picks;
}

export function remember(key: string, picks: AgentModels) {
  writeStorageJson(key, picks);
}

export function rememberAgent(agent: LocalAgentId) {
  writeStorage(AGENT_KEY, agent);
}

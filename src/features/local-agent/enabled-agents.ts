import { create } from 'zustand';
import { LOCAL_AGENT_IDS, type LocalAgentId, type LocalAgentInfo } from '@underleaf/contracts/agent/local-agent';

const KEY = 'underleaf:agents-off';

interface EnabledAgentsState {
  /** The assistants the person turned off. Everything is on until they say otherwise. */
  off: readonly LocalAgentId[];
  setEnabled(agent: LocalAgentId, enabled: boolean): void;
}

function stored(): LocalAgentId[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? LOCAL_AGENT_IDS.filter((id) => parsed.includes(id)) : [];
  } catch {
    return [];
  }
}

/** Which assistants show up in the Agent panel's menu. Turning one off does not uninstall it or sign it out. */
export const useEnabledAgents = create<EnabledAgentsState>((set, get) => ({
  off: stored(),
  setEnabled(agent, enabled) {
    const off = enabled ? get().off.filter((id) => id !== agent) : [...new Set([...get().off, agent])];
    try { window.localStorage.setItem(KEY, JSON.stringify(off)); } catch { /* applies to this visit only */ }
    set({ off });
  },
}));

export function isEnabled(off: readonly LocalAgentId[], agent: LocalAgentId): boolean {
  return !off.includes(agent);
}

/** The assistants the menu offers: installed, and not turned off. */
export function usableAgents(agents: readonly LocalAgentInfo[] | undefined, off: readonly LocalAgentId[]): LocalAgentInfo[] {
  return (agents ?? []).filter((agent) => agent.available && isEnabled(off, agent.id));
}

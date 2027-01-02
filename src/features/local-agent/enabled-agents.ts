import { create } from 'zustand';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_IDS, type LocalAgentId, type LocalAgentInfo, type LocalAgentModel } from '@underleaf/contracts/agent/local-agent';
import { readStorageJson, writeStorageJson } from '@/lib/storage';

const KEY = 'underleaf:agents-off';
const MODELS_KEY = 'underleaf:models-off';

interface EnabledAgentsState {
  /** The assistants the person turned off. Everything is on until they say otherwise. */
  off: readonly LocalAgentId[];
  setEnabled(agent: LocalAgentId, enabled: boolean): void;
  /** Models the person hid from the picker, as `agent/model`. The default entry cannot be hidden. */
  modelsOff: readonly string[];
  setModelEnabled(agent: LocalAgentId, model: string, enabled: boolean): void;
}

/** The key a hidden model is remembered by. */
export function modelKey(agent: LocalAgentId, model: string): string {
  return `${agent}/${model}`;
}

function storedModels(): string[] {
  const parsed = readStorageJson(MODELS_KEY);
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
}

function stored(): LocalAgentId[] {
  const parsed = readStorageJson(KEY);
  return Array.isArray(parsed) ? LOCAL_AGENT_IDS.filter((id) => parsed.includes(id)) : [];
}

/** Which assistants show up in the Agent panel's menu. Turning one off does not uninstall it or sign it out. */
export const useEnabledAgents = create<EnabledAgentsState>((set, get) => ({
  off: stored(),
  setEnabled(agent, enabled) {
    const off = enabled ? get().off.filter((id) => id !== agent) : [...new Set([...get().off, agent])];
    writeStorageJson(KEY, off);
    set({ off });
  },
  modelsOff: storedModels(),
  setModelEnabled(agent, model, enabled) {
    if (model === LOCAL_AGENT_DEFAULT_MODEL) return;
    const key = modelKey(agent, model);
    const modelsOff = enabled ? get().modelsOff.filter((item) => item !== key) : [...new Set([...get().modelsOff, key])];
    writeStorageJson(MODELS_KEY, modelsOff);
    set({ modelsOff });
  },
}));

/** The models the picker offers: everything the assistant lists except what the person hid. */
export function usableModels(agent: LocalAgentId, models: readonly LocalAgentModel[], modelsOff: readonly string[]): LocalAgentModel[] {
  return models.filter((model) => model.id === LOCAL_AGENT_DEFAULT_MODEL || !modelsOff.includes(modelKey(agent, model.id)));
}

export function isEnabled(off: readonly LocalAgentId[], agent: LocalAgentId): boolean {
  return !off.includes(agent);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) useEnabledAgents.setState({ off: stored() });
    else if (event.key === MODELS_KEY) useEnabledAgents.setState({ modelsOff: storedModels() });
  });
}

/** The assistants the menu offers: installed, and not turned off. */
export function usableAgents(agents: readonly LocalAgentInfo[] | undefined, off: readonly LocalAgentId[]): LocalAgentInfo[] {
  return (agents ?? []).filter((agent) => agent.available && isEnabled(off, agent.id));
}

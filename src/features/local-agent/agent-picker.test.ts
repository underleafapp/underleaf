import type { LocalAgentInfo, LocalAgentModel } from '@underleaf/contracts/agent/local-agent';

import { agentPickerLabel } from './agent-picker-label';
import { usableAgents, usableModels } from './enabled-agents';

const levels = [
  { id: 'default', label: 'Default', description: 'Your Claude setting: High' },
  { id: 'low', label: 'Low', description: '' },
  { id: 'high', label: 'High', description: '' },
];
const claude: LocalAgentModel[] = [
  { id: 'default', label: 'Default', description: 'Your Claude setting: Sonnet 5.5', efforts: levels },
  { id: 'sonnet', label: 'Sonnet 5.5', description: '', efforts: levels },
];

describe('agentPickerLabel', () => {
  it('names the model and the level, not the assistant', () => {
    expect(agentPickerLabel('claude', claude, 'sonnet', 'high')).toBe('Sonnet 5.5 · High');
    expect(agentPickerLabel('claude', claude, 'sonnet', 'default')).toBe('Sonnet 5.5');
  });

  it('shows what the default is set to', () => {
    expect(agentPickerLabel('claude', claude, 'default', 'default')).toBe('Sonnet 5.5 · High');
  });

  it('falls back to the assistant when it says nothing of its own setting', () => {
    expect(agentPickerLabel('antigravity', [{ id: 'default', label: 'Default', description: 'Whatever Antigravity is set to' }], 'default', 'default')).toBe('Antigravity');
  });
});

describe('usableAgents', () => {
  const info = (id: LocalAgentInfo['id'], available: boolean): LocalAgentInfo => ({ id, name: id, available, models: [] });
  it('leaves out what is not installed or is switched off', () => {
    const agents = [info('claude', true), info('codex', true), info('opencode', false)];
    expect(usableAgents(agents, ['codex']).map((a) => a.id)).toEqual(['claude']);
  });
});

describe('usableModels', () => {
  it('hides a model the person turned off, never the default', () => {
    const shown = usableModels('claude', claude, ['claude/sonnet', 'claude/default']);
    expect(shown.map((m) => m.id)).toEqual(['default']);
    expect(usableModels('codex', claude, ['claude/sonnet']).map((m) => m.id)).toEqual(['default', 'sonnet']);
  });
});

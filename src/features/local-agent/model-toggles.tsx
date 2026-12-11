import { useEffect, useState } from 'react';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_NAMES, type LocalAgentInfo } from '@underleaf/contracts/agent/local-agent';

import { Switch } from '@/components/ui/switch';

import { isEnabled, modelKey, useEnabledAgents } from './enabled-agents';
import { listLocalAgents } from './local-agent-client';

/**
 * The models each installed assistant lists, each with a switch. A model that
 * is off does not appear in the Agent panel's picker; the assistant's own
 * default always stays.
 */
export function ModelToggles() {
  const [agents, setAgents] = useState<LocalAgentInfo[] | undefined>();
  const off = useEnabledAgents((state) => state.off);
  const modelsOff = useEnabledAgents((state) => state.modelsOff);
  const setModelEnabled = useEnabledAgents((state) => state.setModelEnabled);

  useEffect(() => {
    let live = true;
    listLocalAgents().then((result) => { if (live) setAgents(result.agents); }, () => { if (live) setAgents([]); });
    return () => { live = false; };
  }, []);

  const shown = (agents ?? []).filter((agent) => agent.available && isEnabled(off, agent.id) && agent.models.some((model) => model.id !== LOCAL_AGENT_DEFAULT_MODEL));
  if (shown.length === 0) return null;

  return (
    <section className="mt-5" aria-label="Models">
      <h3 className="mb-1 px-1 text-ui font-semibold">Models</h3>
      <p className="mb-2 px-1 text-2xs text-muted-foreground">Turn off the models you never use so the picker stays short.</p>
      <div className="flex flex-col gap-3">
        {shown.map((agent) => (
          <div key={agent.id} className="rounded-lg bg-background/60 px-3 py-1 ring-1 ring-line">
            <div className="py-1.5 text-2xs font-medium text-muted-foreground">{LOCAL_AGENT_NAMES[agent.id]}</div>
            <ul className="max-h-56 overflow-y-auto" aria-label={`${LOCAL_AGENT_NAMES[agent.id]} models`}>
              {agent.models.filter((model) => model.id !== LOCAL_AGENT_DEFAULT_MODEL).map((model) => (
                <li key={model.id} className="flex items-center gap-3 border-t border-line py-1.5 first:border-t-0">
                  <span className="min-w-0 flex-1 truncate text-ui" title={model.group ? `${model.group} · ${model.label}` : model.label}>
                    {model.label}
                    {model.group ? <span className="text-muted-foreground"> · {model.group}</span> : null}
                  </span>
                  <Switch
                    checked={!modelsOff.includes(modelKey(agent.id, model.id))}
                    onCheckedChange={(on) => setModelEnabled(agent.id, model.id, on)}
                    aria-label={`Show ${model.label} in the picker`}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

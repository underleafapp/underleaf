import { useState } from 'react';
import { CaretRightIcon, CircleNotchIcon } from '@underleaf/document-export/product-icons';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, type LocalAgentId, type LocalAgentInfo } from '@underleaf/contracts/agent/local-agent';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

import { BLURBS, nextStep, statusLine, useAgentSetup, type Work } from './agent-setup';
import { isEnabled, modelKey, useEnabledAgents } from './enabled-agents';

/**
 * Settings > AI agents: one group per assistant, as a macOS settings pane draws them. Its row says
 * where it stands and offers the one thing it needs (Install, Sign in), with a switch for whether the
 * Agent panel offers it; under it, the models the picker shows, folded away until opened.
 */
export function AgentSettings() {
  const setup = useAgentSetup();
  return (
    <div className="flex flex-col gap-3" aria-label="AI assistants" role="list">
      {LOCAL_AGENT_IDS.map((id) => (
        <AgentGroup
          key={id}
          id={id}
          agent={setup.agents?.find((candidate) => candidate.id === id)}
          loading={setup.agents === undefined}
          work={setup.work[id]}
          error={setup.errors[id]}
          enabled={isEnabled(setup.off, id)}
          onEnabled={(on) => setup.setEnabled(id, on)}
          onStart={(step) => void setup.start(id, step)}
          onCancel={() => setup.cancel(id)}
        />
      ))}
    </div>
  );
}

function AgentGroup({ id, agent, loading, work, error, enabled, onEnabled, onStart, onCancel }: {
  id: LocalAgentId;
  agent: LocalAgentInfo | undefined;
  loading: boolean;
  work: Work | undefined;
  error: string | undefined;
  enabled: boolean;
  onEnabled(on: boolean): void;
  onStart(step: 'install' | 'sign-in'): void;
  onCancel(): void;
}) {
  const step = nextStep(agent);
  const name = LOCAL_AGENT_NAMES[id];
  const models = (agent?.models ?? []).filter((model) => model.id !== LOCAL_AGENT_DEFAULT_MODEL);
  const status = error ?? (enabled || step !== 'ready' ? statusLine(step, work, loading, agent?.signedIn) : 'Off. The Agent panel does not offer it.');
  return (
    <section role="listitem" aria-label={name} className="rounded-lg bg-background/60 px-3 ring-1 ring-line">
      <div className="flex items-center gap-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-ui font-medium leading-tight">{name} <span className="font-normal text-muted-foreground">· {BLURBS[id]}</span></p>
          <p className={cn('mt-0.5 truncate text-2xs leading-snug', error ? 'text-destructive' : 'text-muted-foreground')} aria-live="polite">{status}</p>
        </div>
        {work?.phase === 'signing-in' && work.link ? (
          <a href={work.link} target="_blank" rel="noopener noreferrer" className="shrink-0 cursor-default text-2xs text-muted-foreground underline underline-offset-2 hover:text-foreground">Open sign-in page</a>
        ) : null}
        {work ? (
          <Button size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
        ) : step === 'install' || step === 'sign-in' ? (
          <Button size="sm" variant="outline" onClick={() => onStart(step)}>{error ? 'Try Again' : step === 'install' ? 'Install' : 'Sign In'}</Button>
        ) : step === 'unknown' && loading ? <CircleNotchIcon className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label="Looking" /> : null}
        <Switch checked={enabled} onCheckedChange={onEnabled} aria-label={`Use ${name}`} />
      </div>
      {enabled && step !== 'install' && models.length > 0 ? <ModelList id={id} name={name} models={models} /> : null}
    </section>
  );
}

function ModelList({ id, name, models }: { id: LocalAgentId; name: string; models: LocalAgentInfo['models'] }) {
  const [open, setOpen] = useState(false);
  const modelsOff = useEnabledAgents((state) => state.modelsOff);
  const setModelEnabled = useEnabledAgents((state) => state.setModelEnabled);
  const shown = models.filter((model) => !modelsOff.includes(modelKey(id, model.id))).length;
  return (
    <div className="border-t border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full cursor-default items-center gap-1.5 py-2 text-left text-ui outline-none focus-visible:text-foreground">
        <CaretRightIcon className={cn('size-3 text-muted-foreground transition-transform duration-150', open && 'rotate-90')} />
        <span className="flex-1">Models</span>
        <span className="text-2xs text-muted-foreground">{shown === models.length ? `All ${models.length} in the picker` : `${shown} of ${models.length} in the picker`}</span>
      </button>
      {open ? (
        <ul className="max-h-64 overflow-y-auto pb-1 pl-[18px]" aria-label={`${name} models`}>
          {models.map((model) => (
            <li key={model.id} className="flex items-center gap-3 border-t border-line py-1.5">
              <span className="min-w-0 flex-1 truncate text-ui" title={model.group ? `${model.group} · ${model.label}` : model.label}>
                {model.label}
                {model.group ? <span className="text-muted-foreground"> · {model.group}</span> : null}
              </span>
              <Switch
                checked={!modelsOff.includes(modelKey(id, model.id))}
                onCheckedChange={(on) => setModelEnabled(id, model.id, on)}
                aria-label={`Show ${model.label} in the picker`}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

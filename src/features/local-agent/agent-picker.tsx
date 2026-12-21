import { lazy, Suspense, useState } from 'react';
import { CaretUpDownIcon } from '@underleaf/document-export/product-icons';
import { motion } from 'motion/react';
import { LOCAL_AGENT_NAMES, type LocalAgentId, type LocalAgentInfo } from '@underleaf/contracts/agent/local-agent';

import { AgentProviderMark } from '@/components/detent/components/prompt-tray/ProviderMarks';
import { press } from '@/components/detent/lib/motion';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

import { agentPickerLabel } from './agent-picker-label';
import { useEnabledAgents, usableAgents, usableModels } from './enabled-agents';

const AgentPickerMenu = lazy(() => import('./agent-picker-menu').then((module) => ({ default: module.AgentPickerMenu })));

/**
 * The quiet control under the composer: which assistant and model answer and
 * how hard it thinks, read as "Sonnet 5.5 · High". Its menu (`agent-picker-menu.tsx`) loads on first open.
 */
export function AgentPicker({
  agent,
  model,
  effort,
  agents,
  running,
  onPick,
  onEffortChange,
}: {
  agent: LocalAgentId;
  model: string;
  effort: string;
  agents: LocalAgentInfo[] | undefined;
  running: boolean;
  onPick: (agent: LocalAgentId, model: string) => void;
  onEffortChange: (effort: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const off = useEnabledAgents((state) => state.off);
  const modelsOff = useEnabledAgents((state) => state.modelsOff);
  const several = usableAgents(agents, off).length > 1;
  const models = usableModels(agent, agents?.find((candidate) => candidate.id === agent)?.models ?? [], modelsOff);
  const label = agentPickerLabel(agent, models, model, effort);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <motion.button
            type="button"
            whileTap={press}
            aria-label="Model and thinking"
            title={`${LOCAL_AGENT_NAMES[agent]}: ${label}`}
            className="flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 text-xs font-normal text-muted-foreground transition-colors outline-none hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-fill-hover aria-expanded:text-foreground"
          />
        }
      >
        <AgentProviderMark agent={agent} className="size-3.5 shrink-0 opacity-75" />
        <span className="truncate">{label}</span>
        <CaretUpDownIcon className="size-3 shrink-0 opacity-70" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={6}
        className={cn('max-w-[calc(100vw-2rem)] p-0', several ? 'w-[440px]' : 'w-[300px]')}
      >
        <Suspense fallback={<div className={several ? 'h-[min(340px,60vh)]' : 'h-24'} />}>
          <AgentPickerMenu
            agent={agent}
            model={model}
            effort={effort}
            agents={agents}
            running={running}
            onPick={onPick}
            onEffortChange={onEffortChange}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      </PopoverContent>
    </Popover>
  );
}

import { CaretUpDownIcon } from '@phosphor-icons/react';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_IDS, LOCAL_AGENT_MODELS, LOCAL_AGENT_NAMES, type LocalAgentId, type LocalAgentInfo } from '@underleaf/contracts/agent/local-agent';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InputGroupButton } from '@/components/ui/input-group';

const SHORT_NAMES: Readonly<Record<LocalAgentId, string>> = { claude: 'Claude', codex: 'Codex' };

/** What the trigger reads: the agent alone on its own default, else its short name and the pick. */
export function agentPickerLabel(agent: LocalAgentId, model: string): string {
  if (model === LOCAL_AGENT_DEFAULT_MODEL) return LOCAL_AGENT_NAMES[agent];
  const picked = LOCAL_AGENT_MODELS[agent].find((candidate) => candidate.id === model);
  return picked ? `${SHORT_NAMES[agent]} ${picked.label}` : LOCAL_AGENT_NAMES[agent];
}

/**
 * The quiet control in the composer's corner: which assistant on this
 * computer answers, and with which model (Claude Code) or how much thinking
 * (Codex). Switching assistant starts a new conversation; switching model
 * does not.
 */
export function AgentPicker({ agent, model, agents, running, onAgentChange, onModelChange }: {
  agent: LocalAgentId;
  model: string;
  agents: LocalAgentInfo[] | undefined;
  running: boolean;
  onAgentChange: (agent: LocalAgentId) => void;
  onModelChange: (model: string) => void;
}) {
  const installed = (id: LocalAgentId) => agents?.find((candidate) => candidate.id === id)?.available ?? false;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <InputGroupButton size="xs" className="min-w-0 gap-1 font-normal text-muted-foreground hover:text-foreground aria-expanded:text-foreground" aria-label="Assistant and model" />
        }
      >
        <span className="truncate">{agentPickerLabel(agent, model)}</span>
        <CaretUpDownIcon className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Assistant</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={agent} onValueChange={(value) => onAgentChange(value as LocalAgentId)}>
            {LOCAL_AGENT_IDS.map((id) => (
              <DropdownMenuRadioItem key={id} value={id} disabled={running || !installed(id)} closeOnClick>
                <span className="flex-1">{LOCAL_AGENT_NAMES[id]}</span>
                {agents && !installed(id) && <span className="text-2xs text-ink-faint">Not installed</span>}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{agent === 'codex' ? 'Thinking' : 'Model'}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={model} onValueChange={(value) => onModelChange(value as string)}>
            {LOCAL_AGENT_MODELS[agent].map((option) => (
              <DropdownMenuRadioItem key={option.id} value={option.id} closeOnClick className="items-start py-1.5">
                <span className="flex min-w-0 flex-col gap-px">
                  <span>{option.label}</span>
                  <span className="text-2xs text-muted-foreground">{option.description}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

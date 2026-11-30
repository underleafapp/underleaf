import { CaretUpDownIcon } from '@phosphor-icons/react';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, type LocalAgentChoice, type LocalAgentId, type LocalAgentInfo, type LocalAgentModel } from '@underleaf/contracts/agent/local-agent';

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

/** The picked model, or the default when the agent no longer lists the remembered one. */
function pickedModel(models: readonly LocalAgentModel[], model: string): LocalAgentModel | undefined {
  return models.find((candidate) => candidate.id === model) ?? models[0];
}

/** What the trigger reads: the agent alone on its own default, else the model, and the thinking level when one is picked. */
export function agentPickerLabel(agent: LocalAgentId, models: readonly LocalAgentModel[], model: string, effort: string): string {
  const picked = pickedModel(models, model);
  const level = picked?.efforts?.find((candidate) => candidate.id === effort && candidate.id !== LOCAL_AGENT_DEFAULT_MODEL);
  const name = !picked || picked.id === LOCAL_AGENT_DEFAULT_MODEL
    ? LOCAL_AGENT_NAMES[agent]
    : agent === 'claude' ? `${LOCAL_AGENT_NAMES[agent]} ${picked.label}` : picked.label;
  return level ? `${name} · ${level.label}` : name;
}

function ChoiceItems({ choices }: { choices: readonly LocalAgentChoice[] }) {
  return choices.map((option) => (
    <DropdownMenuRadioItem key={option.id} value={option.id} closeOnClick className="items-start py-1.5">
      <span className="flex min-w-0 flex-col gap-px">
        <span>{option.label}</span>
        {option.description ? <span className="text-2xs text-muted-foreground">{option.description}</span> : null}
      </span>
    </DropdownMenuRadioItem>
  ));
}

/**
 * The quiet control in the composer's corner: which assistant on this
 * computer answers, with which of its models, and (Codex) how much it
 * thinks. The models are the ones the agent itself offers on this computer.
 * Switching assistant starts a new conversation; switching model does not.
 */
export function AgentPicker({ agent, model, effort, agents, running, onAgentChange, onModelChange, onEffortChange }: {
  agent: LocalAgentId;
  model: string;
  effort: string;
  agents: LocalAgentInfo[] | undefined;
  running: boolean;
  onAgentChange: (agent: LocalAgentId) => void;
  onModelChange: (model: string) => void;
  onEffortChange: (effort: string) => void;
}) {
  const models = agents?.find((candidate) => candidate.id === agent)?.models ?? [];
  const picked = pickedModel(models, model);
  const efforts = picked?.efforts ?? [];
  const installed = (id: LocalAgentId) => agents?.find((candidate) => candidate.id === id)?.available ?? false;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <InputGroupButton size="xs" className="min-w-0 gap-1 font-normal text-muted-foreground hover:text-foreground aria-expanded:text-foreground" aria-label="Assistant and model" />
        }
      >
        <span className="truncate">{agentPickerLabel(agent, models, model, effort)}</span>
        <CaretUpDownIcon className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-64">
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
        {models.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Model</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={picked?.id} onValueChange={(value) => onModelChange(value as string)}>
                <ChoiceItems choices={models} />
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
        {efforts.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Thinking</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={efforts.some((candidate) => candidate.id === effort) ? effort : LOCAL_AGENT_DEFAULT_MODEL} onValueChange={(value) => onEffortChange(value as string)}>
                <ChoiceItems choices={efforts} />
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

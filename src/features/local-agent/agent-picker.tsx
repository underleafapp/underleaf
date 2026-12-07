import { Fragment } from 'react';
import { CaretUpDownIcon } from '@phosphor-icons/react';
import { LOCAL_AGENT_DEFAULT_MODEL, LOCAL_AGENT_NAMES, type LocalAgentChoice, type LocalAgentId, type LocalAgentInfo, type LocalAgentModel } from '@underleaf/contracts/agent/local-agent';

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

import { useEnabledAgents, usableAgents } from './enabled-agents';

/** The picked model, or the default when the agent no longer lists the remembered one. */
function pickedModel(models: readonly LocalAgentModel[], model: string): LocalAgentModel | undefined {
  return models.find((candidate) => candidate.id === model) ?? models[0];
}

/** What an agent's own setting is called, read from the default entry's description ("Your Claude setting: Sonnet 5.5"). */
function settingName(choice: LocalAgentChoice | undefined): string | undefined {
  return choice?.description.match(/^Your .+? setting: (.+)$/)?.[1];
}

/** What the trigger reads: the model, then the thinking level when one is picked ("Sonnet 5.5 · High"). Only an agent that tells nothing of its own setting shows its name. */
export function agentPickerLabel(agent: LocalAgentId, models: readonly LocalAgentModel[], model: string, effort: string): string {
  const picked = pickedModel(models, model);
  const isDefault = !picked || picked.id === LOCAL_AGENT_DEFAULT_MODEL;
  const name = isDefault ? settingName(picked) ?? LOCAL_AGENT_NAMES[agent] : picked.label;
  const level = picked?.efforts?.find((candidate) => candidate.id === effort && candidate.id !== LOCAL_AGENT_DEFAULT_MODEL);
  const levelName = level?.label ?? (isDefault ? settingName(picked?.efforts?.[0]) : undefined);
  return levelName ? `${name} · ${levelName}` : name;
}

/** The models of one assistant, under the header its provider gives them when it lists several. */
function modelGroups(models: readonly LocalAgentModel[]): { header?: string; models: LocalAgentModel[] }[] {
  const groups: { header?: string; models: LocalAgentModel[] }[] = [];
  for (const model of models) {
    const header = model.group;
    const last = groups[groups.length - 1];
    const into = groups.find((group) => group.header === header);
    if (into) into.models.push(model);
    else if (last && !header && !last.header) last.models.push(model);
    else groups.push({ ...(header ? { header } : {}), models: [model] });
  }
  return groups;
}

const SEPARATOR = '|';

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
 * The quiet control in the composer's corner: which model answers and how
 * hard it thinks, read as "Sonnet 5.5 · High". Every assistant on this
 * computer that is switched on lists its own models here, under its name.
 * Switching assistant starts a new conversation; switching model does not.
 */
export function AgentPicker({ agent, model, effort, agents, running, onPick, onEffortChange }: {
  agent: LocalAgentId;
  model: string;
  effort: string;
  agents: LocalAgentInfo[] | undefined;
  running: boolean;
  onPick: (agent: LocalAgentId, model: string) => void;
  onEffortChange: (effort: string) => void;
}) {
  const off = useEnabledAgents((state) => state.off);
  const offered = usableAgents(agents, off);
  const models = agents?.find((candidate) => candidate.id === agent)?.models ?? [];
  const picked = pickedModel(models, model);
  const efforts = picked?.efforts ?? [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <InputGroupButton size="xs" className="min-w-0 gap-1 font-normal text-muted-foreground hover:text-foreground aria-expanded:text-foreground" aria-label="Model and thinking" />
        }
      >
        <span className="truncate">{agentPickerLabel(agent, models, model, effort)}</span>
        <CaretUpDownIcon className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6} className="max-h-[min(460px,70vh)] w-72 overflow-y-auto">
        <DropdownMenuRadioGroup
          value={`${agent}${SEPARATOR}${picked?.id ?? LOCAL_AGENT_DEFAULT_MODEL}`}
          onValueChange={(value) => {
            const at = String(value).indexOf(SEPARATOR);
            const next = String(value).slice(0, at) as LocalAgentId;
            const nextModel = String(value).slice(at + 1);
            if (next !== agent && running) return;
            onPick(next, nextModel);
          }}
        >
          {offered.map((info, index) => (
            <DropdownMenuGroup key={info.id}>
              {index > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuLabel>{LOCAL_AGENT_NAMES[info.id]}</DropdownMenuLabel>
              {modelGroups(info.models).map((group) => (
                <Fragment key={group.header ?? ''}>
                  {group.header ? <DropdownMenuLabel className="pt-1.5 text-2xs font-normal text-ink-faint">{group.header}</DropdownMenuLabel> : null}
                  {group.models.map((option) => (
                    <DropdownMenuRadioItem key={option.id} value={`${info.id}${SEPARATOR}${option.id}`} disabled={running && info.id !== agent} closeOnClick className="items-start py-1.5">
                      <span className="flex min-w-0 flex-col gap-px">
                        <span>{option.label}</span>
                        {option.description ? <span className="text-2xs text-muted-foreground">{option.description}</span> : null}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </Fragment>
              ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuRadioGroup>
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

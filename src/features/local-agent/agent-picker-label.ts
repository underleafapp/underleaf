import {
  LOCAL_AGENT_DEFAULT_MODEL,
  LOCAL_AGENT_NAMES,
  type LocalAgentChoice,
  type LocalAgentId,
  type LocalAgentModel,
} from '@underleaf/contracts/agent/local-agent';

/** The picked model, or the default when the agent no longer lists the remembered one. */
export function pickedModel(models: readonly LocalAgentModel[], model: string): LocalAgentModel | undefined {
  return models.find((candidate) => candidate.id === model) ?? models[0];
}

/** What an agent's own setting is called, read from the default entry's description ("Your Claude setting: Sonnet 5.5"). */
export function settingName(choice: LocalAgentChoice | undefined): string | undefined {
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

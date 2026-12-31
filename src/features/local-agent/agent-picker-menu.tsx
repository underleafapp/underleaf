import { Fragment, useId, useState, type KeyboardEvent } from 'react';
import { CheckIcon } from '@underleaf/document-export/product-icons';
import { motion, useReducedMotion } from 'motion/react';
import {
  LOCAL_AGENT_DEFAULT_MODEL,
  LOCAL_AGENT_NAMES,
  type LocalAgentId,
  type LocalAgentInfo,
  type LocalAgentModel,
} from '@underleaf/contracts/agent/local-agent';

import { AgentProviderMark } from '@/components/detent/components/prompt-tray/ProviderMarks';
import { spring } from '@/components/detent/lib/motion';
import { AgentEffortPicker } from '@/components/ui/agent-effort-picker';
import { cn } from '@/lib/utils';

import { pickedModel, settingName } from './agent-picker-label';
import { useEnabledAgents, usableAgents, usableModels } from './enabled-agents';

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

/**
 * The picker's menu, loaded on first open: every assistant down the left and
 * the models of the one under the pointer on the right, so changing assistant
 * is one move: point at it, pick a model. Thinking sits under the current
 * assistant's models.
 */
export function AgentPickerMenu({
  agent,
  model,
  effort,
  agents,
  running,
  onPick,
  onEffortChange,
  onClose,
}: {
  agent: LocalAgentId;
  model: string;
  effort: string;
  agents: LocalAgentInfo[] | undefined;
  running: boolean;
  onPick: (agent: LocalAgentId, model: string) => void;
  onEffortChange: (effort: string) => void;
  onClose: () => void;
}) {
  /** The assistant whose models are showing. */
  const [viewing, setViewing] = useState<LocalAgentId>(agent);
  const uid = useId();
  const reduce = useReducedMotion();
  const off = useEnabledAgents((state) => state.off);
  const modelsOff = useEnabledAgents((state) => state.modelsOff);
  const offered = usableAgents(agents, off);
  const models = usableModels(agent, agents?.find((candidate) => candidate.id === agent)?.models ?? [], modelsOff);
  const picked = pickedModel(models, model);
  const efforts = picked?.efforts ?? [];
  const selectedEffortId = efforts.some((candidate) => candidate.id === effort) ? effort : LOCAL_AGENT_DEFAULT_MODEL;
  const info = offered.find((candidate) => candidate.id === viewing) ?? offered.find((candidate) => candidate.id === agent) ?? offered[0];
  const several = offered.length > 1;
  const own = info?.id === agent;
  const infoModels = info ? usableModels(info.id, info.models, modelsOff) : [];

  const onRailKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const usable = offered.filter((candidate) => !(running && candidate.id !== agent));
    const at = usable.findIndex((candidate) => candidate.id === info?.id);
    const next = usable[(at + (event.key === 'ArrowDown' ? 1 : usable.length - 1)) % usable.length];
    if (!next) return;
    setViewing(next.id);
    event.currentTarget.querySelector<HTMLElement>(`[data-agent="${next.id}"]`)?.focus();
  };

  return (
      <div className={cn('flex min-h-0 @max-[380px]:flex-col', several ? 'h-[min(340px,60vh)]' : 'max-h-[min(440px,65vh)]')}>
        {several && (
          <div
            role="tablist"
            aria-label="Assistants"
            aria-orientation="vertical"
            onKeyDown={onRailKeyDown}
            className="flex w-[148px] shrink-0 @max-[380px]:max-h-24 @max-[380px]:w-full @max-[380px]:border-r-0 @max-[380px]:border-b flex-col gap-px overflow-y-auto border-r border-line bg-fill-hover/40 p-1"
          >
            {offered.map((candidate) => {
              const blocked = running && candidate.id !== agent;
              const showing = candidate.id === info?.id;
              const inUse = candidate.id === agent;
              return (
                <button
                  key={candidate.id}
                  type="button"
                  role="tab"
                  data-agent={candidate.id}
                  aria-selected={showing}
                  tabIndex={showing ? 0 : -1}
                  disabled={blocked}
                  title={blocked ? 'Wait for the answer to finish to switch' : undefined}
                  onClick={() => setViewing(candidate.id)}
                  onPointerEnter={() => { if (!blocked) setViewing(candidate.id); }}
                  onFocus={() => { if (!blocked) setViewing(candidate.id); }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-ui ui-focus transition-colors',
                    showing ? 'bg-fill-selected text-foreground' : 'text-muted-foreground',
                    blocked ? 'cursor-not-allowed opacity-45' : !showing && 'hover:bg-fill-hover hover:text-foreground',
                    'focus-visible:ring-2 focus-visible:ring-ring/40',
                  )}
                >
                  <AgentProviderMark agent={candidate.id} className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{LOCAL_AGENT_NAMES[candidate.id]}</span>
                  {inUse && <span aria-label="In use" className="size-1.5 shrink-0 rounded-full bg-brand" />}
                </button>
              );
            })}
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {info && (
            <div className="flex items-center gap-1.5 px-3 pt-2.5 pb-1 text-2xs text-ink-faint">
              <span className="truncate">{own ? `${LOCAL_AGENT_NAMES[info.id]} models` : `Switch to ${LOCAL_AGENT_NAMES[info.id]}: pick a model`}</span>
            </div>
          )}
          <div role="listbox" aria-label={info ? `${LOCAL_AGENT_NAMES[info.id]} models` : 'Models'} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1 [scrollbar-width:thin]">
            {info && modelGroups(infoModels).map((group) => (
              <Fragment key={group.header ?? ''}>
                {group.header ? <div className="px-2 pt-1.5 pb-0.5 text-2xs text-ink-faint">{group.header}</div> : null}
                {group.models.map((option) => {
                  const selected = own && option.id === (picked?.id ?? LOCAL_AGENT_DEFAULT_MODEL);
                  const blocked = running && !own;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={blocked}
                      onClick={() => {
                        if (blocked) return;
                        onPick(info.id, option.id);
                        // Keep thinking levels in reach even when switching assistants.
                        if (!option.efforts?.length) onClose();
                      }}
                      className={cn(
                        'relative flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-ui transition-colors ui-focus',
                        blocked ? 'cursor-not-allowed opacity-45' : 'hover:bg-fill-hover focus-visible:bg-fill-hover',
                      )}
                    >
                      {selected && (
                        <motion.span
                          aria-hidden
                          layoutId={`${uid}-model`}
                          transition={reduce ? { duration: 0 } : spring.snappy}
                          className="absolute inset-0 rounded-md bg-fill-selected"
                        />
                      )}
                      <span className="relative flex min-w-0 flex-1 flex-col gap-px">
                        <span className="truncate text-foreground">{option.id === LOCAL_AGENT_DEFAULT_MODEL ? settingName(option) ? `Default (${settingName(option)})` : 'Default' : option.label}</span>
                        {option.description && option.id !== LOCAL_AGENT_DEFAULT_MODEL ? (
                          <span className="line-clamp-2 text-2xs leading-snug text-muted-foreground">{option.description}</span>
                        ) : option.id === LOCAL_AGENT_DEFAULT_MODEL ? (
                          <span className="text-2xs leading-snug text-muted-foreground">Whatever {LOCAL_AGENT_NAMES[info.id]} is set to</span>
                        ) : null}
                      </span>
                      {selected && <CheckIcon className="relative mt-0.5 size-3.5 shrink-0 text-brand" />}
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </div>
          {own && efforts.length > 0 ? (
            <div className="border-t border-line">
              <AgentEffortPicker efforts={efforts} value={selectedEffortId} onChange={onEffortChange} />
            </div>
          ) : own && picked ? (
            <div className="flex items-center justify-between border-t border-line px-3 py-2 text-2xs text-ink-faint">
              <span>Thinking</span>
              <span>Fixed for {picked.label}</span>
            </div>
          ) : null}
        </div>
      </div>
  );
}

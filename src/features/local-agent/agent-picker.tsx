import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CaretDownIcon, CaretLeftIcon, CaretRightIcon, CheckIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import {
  LOCAL_AGENT_DEFAULT_MODEL,
  LOCAL_AGENT_NAMES,
  type LocalAgentChoice,
  type LocalAgentId,
  type LocalAgentInfo,
  type LocalAgentModel,
} from '@underleaf/contracts/agent/local-agent';

import { AgentProviderMark } from '@/components/detent/components/prompt-tray/ProviderMarks';
import { clamp, dragProps, stepKey, useDetent } from '@/components/detent/lib/detent';
import { press, spring } from '@/components/detent/lib/motion';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

import { useEnabledAgents, usableAgents, usableModels } from './enabled-agents';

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

const SHORT_EFFORT: Readonly<Record<string, string>> = {
  Default: 'Auto',
  Minimal: 'Min',
  Medium: 'Med',
  'Extra high': 'XHigh',
};

function shortEffortLabel(label: string): string {
  return SHORT_EFFORT[label] ?? label;
}

/**
 * Tactile Detent effort selector: drag, flick, tap or step with arrow keys
 * across the active model's reasoning effort stops.
 */
function EffortDetent({
  efforts,
  value,
  onChange,
}: {
  efforts: readonly LocalAgentChoice[];
  value: string;
  onChange: (effortId: string) => void;
}) {
  const activeIndex = Math.max(0, efforts.findIndex((candidate) => candidate.id === value));
  const active = efforts[activeIndex];
  const n = efforts.length;
  const stops = useMemo(() => Array.from({ length: n }, (_, i) => i), [n]);
  const plate = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const names = useRef<(HTMLSpanElement | null)[]>([]);
  const latest = useRef({ efforts, onChange });
  useLayoutEffect(() => {
    latest.current = { efforts, onChange };
  });
  const told = useRef(activeIndex);
  const byHand = useRef(false);

  const tell = (index: number) => {
    const next = latest.current.efforts[index];
    if (!next || index === told.current) return;
    told.current = index;
    latest.current.onChange(next.id);
  };

  const paint = (x: number, v = 0) => {
    const count = latest.current.efforts.length;
    if (count <= 0) return;
    const e = clamp(x, 0, count - 1);
    if (plate.current) {
      const over = x - e;
      const stretch = Math.min(0.12, Math.abs(v) * 0.022, 2 * Math.min(e, count - 1 - e));
      plate.current.style.transformOrigin = over > 0 ? '100% 50%' : over < 0 ? '0% 50%' : '50% 50%';
      plate.current.style.transform = `translate3d(${e * 100}%,0,0) scaleX(${1 + stretch - Math.min(0.16, Math.abs(over) * 0.6)})`;
    }
    names.current.forEach((el, i) => {
      if (el) el.style.opacity = String(0.56 + 0.44 * clamp(1 - Math.abs(x - i), 0, 1));
    });
  };

  const dial = useDetent({
    value: activeIndex,
    stops,
    magnet: 0.42,
    reach: 0.08,
    throw: 0.14,
    spring: { w: 19, z: 0.86 },
    onFrame: (x, v) => paint(x, v),
    onStop: (i) => byHand.current && tell(i),
    onRest: (_, i) => {
      if (byHand.current) tell(i);
      byHand.current = false;
    },
  });

  useEffect(() => {
    if (activeIndex === told.current || dial.mode() === 'held') return;
    told.current = activeIndex;
    dial.to(activeIndex);
  }, [activeIndex, dial]);

  useLayoutEffect(() => {
    paint(dial.get());
  }, [n, dial]);

  const [drag] = useState(() =>
    dragProps(dial, () => ({
      box: () => track.current,
      units: () => latest.current.efforts.length,
      onGrab: () => {
        byHand.current = true;
      },
      onTap: (fraction) => {
        const count = latest.current.efforts.length;
        const i = clamp(Math.floor(fraction * count), 0, count - 1);
        byHand.current = false;
        dial.to(i);
        tell(i);
      },
    })),
  );

  const onTrackKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (stepKey(dial, event)) {
      const targetIndex = clamp(Math.round(dial.target()), 0, n - 1);
      tell(targetIndex);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 border-b border-line px-2 pt-1.5 pb-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-2xs font-medium text-ink-faint">Thinking</span>
        <span className="min-w-0 truncate text-2xs text-muted-foreground" title={active?.description || active?.label}>
          {active?.description || active?.label}
        </span>
      </div>
      <div
        ref={track}
        {...drag}
        role="radiogroup"
        aria-label="Thinking effort"
        onKeyDown={onTrackKeyDown}
        className="relative grid min-w-0 cursor-grab touch-pan-y select-none rounded-full bg-secondary p-0.5 active:cursor-grabbing"
        style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}
      >
        <span
          ref={plate}
          aria-hidden
          className="pointer-events-none absolute inset-y-0.5 left-0.5 rounded-full bg-background shadow-xs ring-1 ring-line will-change-transform dark:bg-white/14"
          style={{ width: `calc((100% - 4px) / ${n})`, transform: `translate3d(${activeIndex * 100}%,0,0)` }}
        />
        {efforts.map((choice, i) => {
          const selected = i === activeIndex;
          return (
            <button
              key={choice.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={choice.label}
              title={choice.description ? `${choice.label} — ${choice.description}` : choice.label}
              onClick={() => {
                if (dial.mode() === 'rest' && dial.target() !== i) {
                  dial.to(i);
                  tell(i);
                }
              }}
              className="relative flex h-7 min-w-0 cursor-[inherit] items-center justify-center rounded-full px-1 text-2xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span
                ref={(el) => {
                  names.current[i] = el;
                }}
                className="relative truncate"
                style={{ opacity: selected ? 1 : 0.58 }}
              >
                {shortEffortLabel(choice.label)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The quiet control in the composer's corner: which model answers and how
 * hard it thinks, read as "Sonnet 5.5 · High". Uses Detent's tactile effort
 * detent at the top and a grouped assistant/model list below.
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
  /** The assistant whose models are showing; undefined shows the list of assistants. */
  const [viewing, setViewing] = useState<LocalAgentId | undefined>(agent);
  const uid = useId();
  const reduce = useReducedMotion();
  const off = useEnabledAgents((state) => state.off);
  const modelsOff = useEnabledAgents((state) => state.modelsOff);
  const offered = usableAgents(agents, off);
  const models = usableModels(agent, agents?.find((candidate) => candidate.id === agent)?.models ?? [], modelsOff);
  const picked = pickedModel(models, model);
  const efforts = picked?.efforts ?? [];
  const selectedEffortId = efforts.some((candidate) => candidate.id === effort) ? effort : LOCAL_AGENT_DEFAULT_MODEL;

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setViewing(agent); }}>
      <PopoverTrigger
        render={
          <motion.button
            type="button"
            whileTap={press}
            aria-label="Model and thinking"
            className="flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-full px-2 text-xs font-normal text-muted-foreground transition-colors outline-none hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-fill-hover aria-expanded:text-foreground"
          />
        }
      >
        <AgentProviderMark agent={agent} className="size-3.5 shrink-0 opacity-75" />
        <span className="truncate">{agentPickerLabel(agent, models, model, effort)}</span>
        <CaretDownIcon className={cn('size-3 shrink-0 opacity-70 transition-transform duration-150', open && 'rotate-180')} />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" sideOffset={8} className="w-[308px] max-w-[calc(100vw-2rem)] p-0">
        {viewing === undefined ? (
          <div role="listbox" aria-label="Assistants" className="p-1">
            {offered.map((info) => {
              const blocked = running && info.id !== agent;
              return (
                <button
                  key={info.id}
                  type="button"
                  role="option"
                  aria-selected={info.id === agent}
                  disabled={blocked}
                  onClick={() => setViewing(info.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-ui outline-none transition-colors',
                    blocked ? 'cursor-not-allowed opacity-45' : 'hover:bg-fill-hover focus-visible:bg-fill-hover',
                  )}
                >
                  <AgentProviderMark agent={info.id} className="size-4 shrink-0 opacity-80" />
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">{LOCAL_AGENT_NAMES[info.id]}</span>
                  {info.id === agent && <span className="truncate text-2xs text-muted-foreground">{agentPickerLabel(agent, models, model, effort)}</span>}
                  {blocked && <span className="text-2xs text-ink-faint">Busy</span>}
                  <CaretRightIcon className="size-3 shrink-0 text-ink-faint" />
                </button>
              );
            })}
          </div>
        ) : (
          (() => {
            const info = offered.find((candidate) => candidate.id === viewing) ?? offered[0];
            if (!info) return null;
            const own = info.id === agent;
            const infoModels = usableModels(info.id, info.models, modelsOff);
            const infoEfforts = own ? efforts : [];
            return (
              <>
                {offered.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setViewing(undefined)}
                    className="flex w-full items-center gap-1.5 border-b border-line px-2.5 py-2 text-left text-2xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground"
                  >
                    <CaretLeftIcon className="size-3" />
                    <AgentProviderMark agent={info.id} className="size-3 opacity-80" />
                    <span>{LOCAL_AGENT_NAMES[info.id]}</span>
                    <span className="ml-auto font-normal text-ink-faint">All assistants</span>
                  </button>
                )}
                {infoEfforts.length > 0 ? (
                  <EffortDetent efforts={infoEfforts} value={selectedEffortId} onChange={onEffortChange} />
                ) : own && picked ? (
                  <div className="flex items-center justify-between border-b border-line px-2.5 py-2 text-2xs text-ink-faint">
                    <span>Thinking</span>
                    <span>Fixed for {picked.label}</span>
                  </div>
                ) : null}
                <div role="listbox" aria-label="Models" className="max-h-[min(320px,55vh)] overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]">
                  {modelGroups(infoModels).map((group) => (
                    <Fragment key={group.header ?? ''}>
                      {group.header ? <div className="px-2 pt-1.5 pb-0.5 text-2xs text-ink-faint">{group.header}</div> : null}
                      {group.models.map((option) => {
                        const selected = own && option.id === (picked?.id ?? LOCAL_AGENT_DEFAULT_MODEL);
                        const switchingBlocked = running && !own;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            disabled={switchingBlocked}
                            onClick={() => {
                              if (switchingBlocked) return;
                              onPick(info.id, option.id);
                              setOpen(false);
                            }}
                            className={cn(
                              'relative flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-ui transition-colors outline-none',
                              switchingBlocked ? 'cursor-not-allowed opacity-45' : 'hover:bg-fill-hover focus-visible:bg-fill-hover',
                            )}
                          >
                            {selected && (
                              <motion.span
                                aria-hidden
                                layoutId={`${uid}-model`}
                                transition={reduce ? { duration: 0 } : spring.snappy}
                                className="absolute inset-0 rounded-lg bg-fill-selected"
                              />
                            )}
                            <span className="relative flex min-w-0 flex-1 flex-col gap-px">
                              <span className="flex items-center gap-1.5 font-medium text-foreground">
                                <span className="truncate">{option.label}</span>
                              </span>
                              {option.description ? (
                                <span className="line-clamp-2 text-2xs leading-snug text-muted-foreground">{option.description}</span>
                              ) : null}
                            </span>
                            {selected && <CheckIcon className="relative mt-0.5 size-3.5 shrink-0 text-brand" />}
                          </button>
                        );
                      })}
                    </Fragment>
                  ))}
                </div>
              </>
            );
          })()
        )}
      </PopoverContent>
    </Popover>
  );
}

import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import type { LocalAgentChoice } from '@underleaf/contracts/agent/local-agent';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';
import { CONTROL_KEY, CONTROL_TRACK } from './segmented';

const SHORT_EFFORT: Readonly<Record<string, string>> = {
  Default: 'Auto',
  Minimal: 'Min',
  Medium: 'Med',
  'Extra high': 'XHigh',
};

export function AgentEffortPicker({ efforts, value, onChange }: {
  efforts: readonly LocalAgentChoice[];
  value: string;
  onChange: (effortId: string) => void;
}) {
  const activeIndex = Math.max(0, efforts.findIndex((candidate) => candidate.id === value));
  const active = efforts[activeIndex];
  const reduce = useReducedMotion();
  if (!active) return null;
  const description = active.description || active.label;

  return (
    <div className="flex flex-col gap-1.5 px-2 pt-2 pb-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-2xs font-medium text-ink-faint">Thinking</span>
        <span className="min-w-0 truncate text-2xs text-muted-foreground" title={description}>
          {description}
        </span>
      </div>
      <RadioGroup
        value={active.id}
        onValueChange={(next) => onChange(next)}
        aria-label="Thinking effort"
        className={cn("relative flex min-w-0 p-0.5", CONTROL_TRACK)}
      >
        <motion.span
          aria-hidden
          className={cn("pointer-events-none absolute inset-y-0.5 left-0.5", CONTROL_KEY)}
          style={{ width: `calc((100% - 4px) / ${efforts.length})` }}
          initial={false}
          animate={{ x: `${activeIndex * 100}%` }}
          transition={{ duration: reduce ? 0 : 0.15, ease: 'easeOut' }}
        />
        {efforts.map((choice) => (
          <Radio.Root
            key={choice.id}
            value={choice.id}
            aria-label={choice.label}
            title={choice.description ? `${choice.label} — ${choice.description}` : choice.label}
            className="relative flex h-7 min-w-0 flex-1 items-center justify-center rounded-key px-1 text-xs font-medium text-muted-foreground ui-focus data-checked:text-foreground"
          >
            <span className="truncate">{SHORT_EFFORT[choice.label] ?? choice.label}</span>
          </Radio.Root>
        ))}
      </RadioGroup>
    </div>
  );
}

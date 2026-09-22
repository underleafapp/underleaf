import type React from 'react';

import { CaretRightIcon, CheckIcon } from '@phosphor-icons/react';

import { cn } from '@/lib/utils';

type PrimaryFormat = 'pdf' | 'docx';
type AdditionalFormat = 'markdown' | 'html' | 'typst' | 'underleaf';

interface FormatOptionProps {
  format: PrimaryFormat;
  selected: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  title: string;
  description: string;
}

export function FormatOption({ format, selected, onSelect, icon, title, description }: FormatOptionProps) {
  return (
    <button
      type="button"
      data-format={format}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex min-h-11 items-center gap-3 rounded-xl border px-3 text-left text-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
        selected ? 'border-foreground/25 bg-muted font-medium' : 'border-border',
      )}
    >
      <span className={cn('flex size-8 items-center justify-center rounded-lg', selected ? 'bg-background' : 'bg-muted')}>{icon}</span>
      <span className="min-w-0 flex-1"><span className="block text-foreground">{title}</span><span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">{description}</span></span>
      <CaretRightIcon className="size-4 text-muted-foreground" />
    </button>
  );
}

interface AdditionalFormatOptionProps {
  format: AdditionalFormat;
  selected: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  title: string;
  description: string;
}

export function AdditionalFormatOption({ format, selected, onSelect, icon, title, description }: AdditionalFormatOptionProps) {
  return (
    <button
      type="button"
      data-format={format}
      aria-pressed={selected}
      onClick={onSelect}
      className="flex items-center gap-3 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <span className="text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-[11px] text-muted-foreground">{description}</span></span>
      {selected && <CheckIcon className="size-3.5" />}
    </button>
  );
}

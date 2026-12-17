import { applyStyleValues, storedStyleRef, styleValuesOf, TYPEFACES, typefaceOf, type StyleLayout, type StyleValues } from '@underleaf/document-core/style';
import { contrastRatio, MIN_ACCENT_CONTRAST, THEME_FONT_LABELS, type StyleTokens } from '@underleaf/document-core/theme';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { PublishingSettings } from '@/editor/document/schema';
import { useDocumentStore } from '@/editor/document/store';
import { FONT_CATALOG } from '@/lib/fonts';
import { cn } from '@/lib/utils';
import { FIELD } from './page-settings-controls';

export type LookChange = { tokens?: Partial<StyleTokens>; layout?: Partial<StyleLayout> };

type Publishing = PublishingSettings & Record<string, unknown>;

/** Merge a change into look values. */
export function withChange(values: StyleValues, change: LookChange): StyleValues {
  return { ...values, tokens: { ...values.tokens, ...change.tokens }, layout: { ...values.layout, ...change.layout } };
}

/**
 * The document's look (typefaces, sizes, colors, heading, table and paragraph
 * treatment) with every value filled in, and one way to change it. Changes are
 * stored as differences from the built-in look the document is based on, so
 * older documents keep rendering as they did.
 */
export function useDocumentLook() {
  const publishing = useDocumentStore((s) => s.publishing) as Publishing;
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  return {
    values: styleValuesOf(publishing),
    change: (change: LookChange) => setPublishing((previous) => {
      const current = previous as Publishing;
      return applyStyleValues(current, withChange(styleValuesOf(current), change), storedStyleRef(current) ?? null);
    }),
  };
}

const SERIF = new Set(['latin-modern', 'source-serif-4', 'lora', 'eb-garamond', 'playfair-display']);
const CUSTOM = 'custom';

export function fontStack(id: string): string {
  const family = FONT_CATALOG.find((candidate) => candidate.id === id)?.family ?? THEME_FONT_LABELS[id] ?? id;
  return `"${family}", ${SERIF.has(id) ? 'serif' : 'sans-serif'}`;
}

/** Typeface pairings (body, headings and code together), each shown in its own heading face. */
export function TypefaceSelect({ tokens, onChange }: { tokens: StyleTokens; onChange: (change: LookChange) => void }) {
  const face = typefaceOf(tokens);
  return (
    <Select
      value={face?.id ?? CUSTOM}
      onValueChange={(id) => {
        const next = TYPEFACES.find((candidate) => candidate.id === id);
        if (next) onChange({ tokens: { bodyFont: next.bodyFont, headingFont: next.headingFont, monoFont: next.monoFont } });
      }}
    >
      <SelectTrigger size="sm" aria-label="Typeface" className={cn(FIELD, 'w-44')}>
        <SelectValue>
          {() => <span className="truncate" style={{ fontFamily: fontStack(tokens.headingFont) }}>{face?.label ?? THEME_FONT_LABELS[tokens.bodyFont]}</span>}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false} className="max-h-80">
        {TYPEFACES.map((candidate) => (
          <SelectItem key={candidate.id} value={candidate.id}>
            <span style={{ fontFamily: fontStack(candidate.headingFont) }}>{candidate.label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const ACCENTS = ['#1d4ed8', '#4f46e5', '#7c3aed', '#0f766e', '#059669', '#be123c', '#7f1d1d', '#9a3412', '#3f3f46'] as const;
const ACCENT_NAMES: Record<(typeof ACCENTS)[number], string> = {
  '#1d4ed8': 'Blue',
  '#4f46e5': 'Indigo',
  '#7c3aed': 'Violet',
  '#0f766e': 'Teal',
  '#059669': 'Green',
  '#be123c': 'Rose',
  '#7f1d1d': 'Maroon',
  '#9a3412': 'Rust',
  '#3f3f46': 'Graphite',
};

/** Curated accents plus any color readable on the page. */
export function AccentPicker({ value, pageColor, onChange }: { value: string; pageColor: string; onChange: (color: string) => void }) {
  const current = value.toLowerCase();
  const custom = !ACCENTS.includes(current as (typeof ACCENTS)[number]);
  const readable = (color: string) => contrastRatio(color, pageColor) >= MIN_ACCENT_CONTRAST;
  const swatch = 'size-4 shrink-0 cursor-pointer rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] outline-offset-2 transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]';
  return (
    <div
      className="flex items-center gap-1.5"
      role="radiogroup"
      aria-label="Accent color"
      onKeyDown={(event) => {
        const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const at = ACCENTS.indexOf(current as (typeof ACCENTS)[number]);
        const next = ACCENTS[(Math.max(at, step > 0 ? -1 : 0) + step + ACCENTS.length) % ACCENTS.length];
        onChange(next);
        event.currentTarget.querySelector<HTMLElement>(`[data-accent="${next}"]`)?.focus();
      }}
    >
      {ACCENTS.map((color, index) => (
        <button
          key={color}
          type="button"
          role="radio"
          data-accent={color}
          aria-checked={color === current}
          tabIndex={color === current || (custom && index === 0) ? 0 : -1}
          aria-label={ACCENT_NAMES[color]}
          title={ACCENT_NAMES[color]}
          onClick={() => onChange(color)}
          className={cn(swatch, color === current && 'outline-[1.5px] outline-foreground outline-solid hover:scale-100')}
          style={{ backgroundColor: color }}
        />
      ))}
      <label
        title="Another color"
        className={cn('relative overflow-hidden', swatch, custom && 'outline-[1.5px] outline-foreground outline-solid')}
        style={{ background: custom ? current : 'conic-gradient(#e11d48, #d97706, #059669, #0ea5e9, #7c3aed, #e11d48)' }}
      >
        <input
          type="color"
          aria-label="Another accent color"
          value={/^#[0-9a-f]{6}$/i.test(current) ? current : '#1d4ed8'}
          onChange={(event) => { if (readable(event.target.value)) onChange(event.target.value); }}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

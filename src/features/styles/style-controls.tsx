import { TYPEFACES, typefaceOf, type StyleLayout } from '@underleaf/document-core/style';
import { contrastRatio, MIN_ACCENT_CONTRAST, THEME_FONT_LABELS, type StyleTokens } from '@underleaf/document-core/theme';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { FONT_CATALOG } from '@/lib/fonts';
import { cn } from '@/lib/utils';
import { FIELD, PanelField, PanelRow, Stepper } from '@/features/page-settings/page-settings-controls';
import type { StyleChange } from './use-document-style';

const FONT_SIZES = [9, 10, 10.5, 11, 12, 13, 14] as const;
const LINE_SPACINGS = [
  { value: '0.5', label: 'Tight' },
  { value: '0.65', label: 'Normal' },
  { value: '0.8', label: 'Relaxed' },
  { value: '1', label: 'Double' },
] as const;
const ACCENTS = ['#1d4ed8', '#4f46e5', '#7c3aed', '#0f766e', '#059669', '#be123c', '#7f1d1d', '#9a3412', '#3f3f46'] as const;
const SERIF = new Set(['latin-modern', 'source-serif-4', 'lora', 'eb-garamond', 'playfair-display']);
const CUSTOM = 'custom';

/** Older documents use spacings between the steps (0.55); the closest step is shown. */
function nearestLineSpacing(value: number): string {
  return LINE_SPACINGS.reduce((best, option) => (Math.abs(Number(option.value) - value) < Math.abs(Number(best.value) - value) ? option : best)).value;
}

export function fontStack(id: string): string {
  const family = FONT_CATALOG.find((candidate) => candidate.id === id)?.family ?? THEME_FONT_LABELS[id] ?? id;
  return `"${family}", ${SERIF.has(id) ? 'serif' : 'sans-serif'}`;
}

/**
 * The four things a person decides about a style: typeface, size, line
 * spacing and color. Everything else about the look (heading treatment,
 * tables, corners, indents, paper) is the style's own character.
 */
export function StyleControls({ tokens, layout, onChange }: {
  tokens: StyleTokens;
  layout: StyleLayout;
  onChange: (change: StyleChange) => void;
}) {
  const face = typefaceOf(tokens);
  return (
    <div className="flex flex-col gap-1 px-3 pt-1 pb-2">
      <PanelRow label="Typeface">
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
      </PanelRow>
      <PanelRow label="Size">
        <Stepper label="Font size" value={layout.fontSize} steps={FONT_SIZES} format={(value) => `${value} pt`} onChange={(fontSize) => onChange({ layout: { fontSize } })} />
      </PanelRow>
      <PanelField label="Line spacing">
        <Segmented label="Line spacing" value={nearestLineSpacing(layout.lineSpacing)} options={LINE_SPACINGS} onChange={(value) => onChange({ layout: { lineSpacing: Number(value) } })} />
      </PanelField>
      <PanelRow label="Color">
        <AccentPicker value={tokens.accent} onChange={(accent) => onChange({ tokens: { accent } })} />
      </PanelRow>
    </div>
  );
}

/** Curated accents plus any readable color. Links, accented headings and the first chart color use it. */
function AccentPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const current = value.toLowerCase();
  const custom = !ACCENTS.includes(current as (typeof ACCENTS)[number]);
  // Every style is on light paper; white is the strictest page to read against.
  const readable = (color: string) => contrastRatio(color, '#ffffff') >= MIN_ACCENT_CONTRAST;
  const swatch = 'size-4 shrink-0 cursor-pointer rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] outline-offset-2 transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]';
  return (
    <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Accent color">
      {ACCENTS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={color === current}
          aria-label={color}
          title={color}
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

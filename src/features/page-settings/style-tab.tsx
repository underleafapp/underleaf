import {
  contrastRatio,
  MIN_ACCENT_CONTRAST,
  resolveTheme,
  resolveThemeTokens,
  THEME_FONT_LABELS,
  THEME_PRESETS,
  SURFACES,
  type ThemeId,
} from '@underleaf/document-core/theme';

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { useDocumentStore } from '@/editor/document/store';
import { FONT_CATALOG, FONT_CATEGORIES, FONT_CATEGORY_LABELS, fontIdForStoredValue } from '@/lib/fonts';
import { cn } from '@/lib/utils';
import { FIELD, PanelField, PanelRow, PanelSection, patch, Stepper, SwitchRow, type SetPublishing } from './page-settings-controls';

const DEFAULT_BODY_FONT = 'latin-modern';

const LINE_SPACINGS = [
  { value: '0.5', label: 'Tight' },
  { value: '0.65', label: 'Normal' },
  { value: '0.8', label: 'Relaxed' },
  { value: '1', label: 'Double' },
] as const;

/** Templates use spacings between the steps (conference: 0.55); the closest step is the one shown. */
function nearestLineSpacing(value: number): string {
  return LINE_SPACINGS.reduce((best, option) => (Math.abs(Number(option.value) - value) < Math.abs(Number(best.value) - value) ? option : best)).value;
}

const ACCENTS = ['#1d4ed8', '#4f46e5', '#7c3aed', '#059669', '#0f766e', '#e11d48', '#9a3412', '#d97706', '#38bdf8', '#fbbf24', '#3f3f46', '#0f172a'] as const;

const FONT_SIZES = [9, 10, 10.5, 11, 12, 13, 14] as const;

type StyleOverrides = Record<string, unknown>;

/** The look of the page: style preset, text and accent. A style changes paper, color and layout, never the font. */
export function StyleTab() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const theme = resolveTheme(publishing);
  const preset = THEME_PRESETS.find((candidate) => candidate.id === theme.id) ?? THEME_PRESETS[0];
  const style = (publishing.style ?? {}) as StyleOverrides;

  // A body font set as a style token wins over `fontFamily`; otherwise the stored family shows, even one themes do not know.
  const fontId = (typeof style.bodyFont === 'string' ? undefined : fontIdForStoredValue(publishing.fontFamily)) ?? theme.tokens.bodyFont;
  const accent = theme.accent.toLowerCase();
  // Colors that would be unreadable on this page are not offered at all.
  const accents = ACCENTS.filter((color) => contrastRatio(color, theme.bg) >= MIN_ACCENT_CONTRAST);

  const applyStyle = (id: ThemeId) => {
    const next = THEME_PRESETS.find((candidate) => candidate.id === id)!;
    const { tokens } = resolveThemeTokens(publishing);
    // Keep the fonts on the page: `fontFamily` stays, and any face the new style would change is pinned as a token.
    const fonts: StyleOverrides = {};
    if (tokens.bodyFont !== next.tokens.bodyFont) fonts.bodyFont = tokens.bodyFont;
    if (tokens.headingFont !== next.tokens.headingFont) fonts.headingFont = tokens.headingFont;
    patch(setPublishing, {
      theme: id === 'classic' ? undefined : id,
      style: Object.keys(fonts).length > 0 ? fonts : undefined,
      accentColor: undefined,
    });
  };

  const applyFont = (id: string) => {
    // `fontFamily` sets body and headings together; drop the style tokens that would override it.
    const { bodyFont: _body, headingFont: _heading, ...rest } = style;
    patch(setPublishing, { fontFamily: id, style: Object.keys(rest).length > 0 ? rest : undefined });
  };

  return (
    <>
      <PanelSection title="Style">
        <div className="grid grid-cols-4 gap-x-2 gap-y-2.5 px-1">
          {THEME_PRESETS.map((candidate) => (
            <ThemeTile
              key={candidate.id}
              id={candidate.id}
              headingFont={theme.tokens.headingFont}
              selected={theme.id === candidate.id}
              onSelect={() => applyStyle(candidate.id as ThemeId)}
            />
          ))}
        </div>
        <p className="mt-1.5 px-1 text-xs text-muted-foreground leading-snug">{preset.description}</p>
      </PanelSection>

      <PanelSection title="Text">
        <PanelRow label="Font">
          <Select value={fontId} onValueChange={(value) => value && applyFont(value)}>
            <SelectTrigger size="sm" aria-label="Font" className={cn(FIELD, 'w-40')}>
              <SelectValue>
                {(value: string | null) => {
                  const font = FONT_CATALOG.find((candidate) => candidate.id === value);
                  return <span className="truncate" style={{ fontFamily: fontStack(value ?? fontId) }}>{font?.family ?? THEME_FONT_LABELS[value ?? ''] ?? value}</span>;
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false} className="max-h-80">
              {FONT_CATEGORIES.map((category) => (
                <SelectGroup key={category}>
                  <SelectLabel>{FONT_CATEGORY_LABELS[category]}</SelectLabel>
                  {/* The built-in default face is not a catalog file, but picking another font must be undoable. */}
                  {category === 'serif' && (
                    <SelectItem value={DEFAULT_BODY_FONT} style={{ fontFamily: fontStack(DEFAULT_BODY_FONT) }}>{THEME_FONT_LABELS[DEFAULT_BODY_FONT]}</SelectItem>
                  )}
                  {FONT_CATALOG.filter((font) => font.category === category).map((font) => (
                    <SelectItem key={font.id} value={font.id} style={{ fontFamily: font.family }}>{font.family}</SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </PanelRow>
        <PanelRow label="Size">
          <Stepper
            label="Font size"
            value={publishing.fontSize ?? 11}
            steps={FONT_SIZES}
            format={(value) => `${value} pt`}
            onChange={(fontSize) => patch(setPublishing, { fontSize })}
          />
        </PanelRow>
        <PanelField label="Line spacing">
          <Segmented
            label="Line spacing"
            value={nearestLineSpacing(publishing.lineSpacing ?? 0.65)}
            options={LINE_SPACINGS}
            onChange={(value) => patch(setPublishing, { lineSpacing: Number(value) })}
          />
        </PanelField>
        <SwitchRow id="page-justify" label="Justify" checked={publishing.justify === true} onChange={(justify) => patch(setPublishing, { justify })} />
      </PanelSection>

      <PanelSection title="Accent">
        <div className="flex flex-wrap gap-2 px-1 py-0.5" role="radiogroup" aria-label="Accent color">
          {accents.map((color) => {
            const selected = color === accent;
            return (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={color}
                title={color}
                onClick={() => patch(setPublishing, { accentColor: undefined, style: { ...style, accent: color } })}
                className={cn(
                  'size-[18px] cursor-pointer rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] outline-offset-2 dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)] transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring',
                  selected && 'outline-[1.5px] outline-foreground outline-solid hover:scale-100',
                )}
                style={{ backgroundColor: color }}
              />
            );
          })}
        </div>
      </PanelSection>
    </>
  );
}

/** A tiny page in the style's paper and accent, set in the document's own heading face; the name sits underneath. */
function ThemeTile({ id, headingFont, selected, onSelect }: { id: ThemeId; headingFont: string; selected: boolean; onSelect: () => void }) {
  const preset = THEME_PRESETS.find((candidate) => candidate.id === id)!;
  const surface = SURFACES[preset.tokens.surface];
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={preset.label}
      title={preset.description}
      onClick={onSelect}
      className="group flex min-w-0 cursor-pointer flex-col items-center gap-1.5 focus-visible:outline-none"
    >
      <span
        className={cn(
          'relative flex aspect-[5/4] w-full items-center justify-center rounded-[9px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.07)] outline-offset-2 transition-[outline-color,transform] duration-150 dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]',
          selected ? 'outline-[1.5px] outline-foreground outline-solid' : 'outline-transparent group-hover:-translate-y-px group-focus-visible:outline-2 group-focus-visible:outline-ring',
        )}
        style={{ backgroundColor: surface.bg, color: surface.ink }}
      >
        <span className="text-base leading-none" style={{ fontFamily: fontStack(headingFont), fontWeight: preset.tokens.headingWeight === 'bold' ? 600 : 400 }}>Aa</span>
        <span className="absolute right-1.5 bottom-1.5 size-[5px] rounded-full" style={{ backgroundColor: preset.tokens.accent }} />
      </span>
      <span className={cn('max-w-full truncate text-2xs leading-none transition-colors', selected ? 'font-medium text-foreground' : 'text-muted-foreground group-hover:text-foreground')}>{preset.label}</span>
    </button>
  );
}

/** A catalog font with a generic fallback, so a face not yet loaded still reads as serif or sans. */
function fontStack(id: string): string {
  const font = FONT_CATALOG.find((candidate) => candidate.id === id);
  const family = font?.family ?? THEME_FONT_LABELS[id] ?? id;
  return `"${family}", ${font?.category === 'sans' ? 'sans-serif' : 'serif'}`;
}

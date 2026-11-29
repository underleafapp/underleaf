import { useState, type ReactNode } from 'react';
import { CaretRightIcon } from '@phosphor-icons/react';
import { HEADING_NUMBERING_OPTIONS, type StyleLayout } from '@underleaf/document-core/style';
import {
  contrastRatio,
  MIN_ACCENT_CONTRAST,
  SURFACES,
  THEME_FONT_LABELS,
  THEME_MONO_FONTS,
  THEME_TEXT_FONTS,
  type StyleTokens,
  type SurfaceId,
} from '@underleaf/document-core/theme';

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { Switch } from '@/components/ui/switch';
import { FONT_CATALOG } from '@/lib/fonts';
import { cn } from '@/lib/utils';
import { FIELD, Stepper } from '@/features/page-settings/page-settings-controls';
import type { StyleChange } from './use-document-style';

const FONT_SIZES = [9, 10, 10.5, 11, 12, 13, 14] as const;
const LINE_SPACINGS = [
  { value: '0.5', label: 'Tight' },
  { value: '0.65', label: 'Normal' },
  { value: '0.8', label: 'Relaxed' },
  { value: '1', label: 'Double' },
] as const;
const ACCENTS = ['#1d4ed8', '#1e40af', '#4f46e5', '#7c3aed', '#0f766e', '#059669', '#be123c', '#7f1d1d', '#9a3412', '#3f3f46', '#1b1b1b'] as const;
const NUMBERING_LABELS: Record<(typeof HEADING_NUMBERING_OPTIONS)[number], string> = {
  off: 'None', '1': '1, 2, 3', '1.1': '1.1', '1.1.1': '1.1.1', I: 'I, II, III', 'I.1': 'I.1', a: 'a, b, c', 'a.1': 'a.1',
};
/** Light papers only: a style is for print. A document on a retired dark paper still shows its own. */
const PAPERS: readonly SurfaceId[] = ['white', 'ivory'];
const SERIF = new Set(['latin-modern', 'source-serif-4', 'lora', 'eb-garamond', 'playfair-display']);

/** Templates and old documents use spacings between the steps (conference: 0.55); the closest step is shown. */
function nearestLineSpacing(value: number): string {
  return LINE_SPACINGS.reduce((best, option) => (Math.abs(Number(option.value) - value) < Math.abs(Number(best.value) - value) ? option : best)).value;
}

export function fontStack(id: string): string {
  const font = FONT_CATALOG.find((candidate) => candidate.id === id);
  const family = font?.family ?? THEME_FONT_LABELS[id] ?? id;
  return `"${family}", ${SERIF.has(id) ? 'serif' : id.includes('mono') || id === 'source-code-pro' ? 'monospace' : 'sans-serif'}`;
}

export interface StyleControlsProps {
  tokens: StyleTokens;
  layout: StyleLayout;
  /** `tokens.<name>` / `layout.<name>` keys that differ from the style. */
  changed: ReadonlySet<string>;
  /** The style's own values, shown when hovering a change dot. */
  styleTokens: StyleTokens;
  styleLayout: StyleLayout;
  onChange: (change: StyleChange) => void;
  onReset: (key: string) => void;
}

type Ctx = StyleControlsProps;

/** A collapsible group of settings; a dot on the title when anything in it differs from the style. */
function Group({ title, keys, ctx, defaultOpen, children }: { title: string; keys: readonly string[]; ctx: Ctx; defaultOpen?: boolean; children: ReactNode }) {
  const storageKey = `underleaf:style-group:${title}`;
  const [open, setOpen] = useState(() => {
    try { const stored = window.localStorage.getItem(storageKey); return stored === null ? Boolean(defaultOpen) : stored === 'true'; } catch { return Boolean(defaultOpen); }
  });
  const toggle = () => {
    setOpen(!open);
    try { window.localStorage.setItem(storageKey, String(!open)); } catch { /* private window */ }
  };
  const count = keys.filter((key) => ctx.changed.has(key)).length;
  return (
    <section className="px-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-left text-ui font-medium text-foreground/90 transition-colors hover:bg-fill-hover"
      >
        <CaretRightIcon className={cn('size-3 text-muted-foreground transition-transform duration-150', open && 'rotate-90')} />
        <span className="flex-1">{title}</span>
        {count > 0 && <span className="text-2xs font-normal text-muted-foreground" title={`${count} changed from the style`}>{count} changed</span>}
      </button>
      {open && <div className="flex flex-col gap-1 pt-0.5 pb-2.5">{children}</div>}
    </section>
  );
}

/** A setting row; a changed value gets a dot that puts the style's value back. */
function Row({ label, field, ctx, styleValue, stacked, nested, htmlFor, children }: { label: string; field: string; ctx: Ctx; styleValue?: string; stacked?: boolean; nested?: boolean; htmlFor?: string; children: ReactNode }) {
  const changed = ctx.changed.has(field);
  const labelNode = (
    <label htmlFor={htmlFor} className={cn('relative shrink-0 text-ui text-foreground/85', nested && 'ml-3 text-muted-foreground', changed && 'text-foreground')}>
      {changed && (
        <button
          type="button"
          onClick={() => ctx.onReset(field)}
          aria-label={`Reset ${label.toLowerCase()} to the style${styleValue ? ` (${styleValue})` : ''}`}
          title={`Changed. Click to reset${styleValue ? ` to ${styleValue}` : ''}.`}
          className="absolute top-1/2 -left-3 flex size-3 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full"
        >
          <span className="size-1.5 rounded-full bg-brand" />
        </button>
      )}
      {label}
    </label>
  );
  if (stacked) return <div className="flex flex-col gap-1.5 px-1 pl-3 pt-1 pb-1.5">{labelNode}{children}</div>;
  return <div className="flex min-h-8 items-center justify-between gap-3 px-1 pl-3">{labelNode}{children}</div>;
}

function FontSelect({ label, value, fonts, onChange }: { label: string; value: string; fonts: readonly string[]; onChange: (id: string) => void }) {
  const groups = [
    { label: 'Serif', ids: fonts.filter((id) => SERIF.has(id)) },
    { label: 'Sans serif', ids: fonts.filter((id) => !SERIF.has(id) && !(THEME_MONO_FONTS as readonly string[]).includes(id)) },
    { label: 'Monospace', ids: fonts.filter((id) => (THEME_MONO_FONTS as readonly string[]).includes(id)) },
  ].filter((group) => group.ids.length > 0);
  return (
    <Select value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger size="sm" aria-label={label} className={cn(FIELD, 'w-40')}>
        <SelectValue>{(id: string | null) => <span className="truncate" style={{ fontFamily: fontStack(id ?? value) }}>{THEME_FONT_LABELS[id ?? value] ?? id}</span>}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false} className="max-h-80">
        {groups.map((group) => (
          <SelectGroup key={group.label}>
            {groups.length > 1 && <SelectLabel>{group.label}</SelectLabel>}
            {group.ids.map((id) => <SelectItem key={id} value={id} style={{ fontFamily: fontStack(id) }}>{THEME_FONT_LABELS[id]}</SelectItem>)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

const fontLabel = (id: string) => THEME_FONT_LABELS[id] ?? id;
const BODY_FONTS = THEME_TEXT_FONTS.filter((id) => id !== 'playfair-display');

/** Every primitive of a style, in five groups. */
export function StyleControls(ctx: StyleControlsProps) {
  const { tokens, layout, styleTokens, styleLayout, onChange } = ctx;
  const token = <K extends keyof StyleTokens>(name: K) => (value: StyleTokens[K]) => onChange({ tokens: { [name]: value } as Partial<StyleTokens> });
  const set = <K extends keyof StyleLayout>(name: K) => (value: StyleLayout[K]) => onChange({ layout: { [name]: value } as Partial<StyleLayout> });
  const surface = SURFACES[tokens.surface];
  const papers = PAPERS.includes(tokens.surface) ? PAPERS : [...PAPERS, tokens.surface];

  return (
    <div className="flex flex-col pt-1">
      <Group title="Text" ctx={ctx} defaultOpen keys={['tokens.bodyFont', 'layout.fontSize', 'layout.lineSpacing', 'tokens.paragraphStyle', 'layout.justify']}>
        <Row label="Font" field="tokens.bodyFont" ctx={ctx} styleValue={fontLabel(styleTokens.bodyFont)}>
          <FontSelect label="Body font" value={tokens.bodyFont} fonts={BODY_FONTS} onChange={(id) => token('bodyFont')(id as StyleTokens['bodyFont'])} />
        </Row>
        <Row label="Size" field="layout.fontSize" ctx={ctx} styleValue={`${styleLayout.fontSize} pt`}>
          <Stepper label="Font size" value={layout.fontSize} steps={FONT_SIZES} format={(value) => `${value} pt`} onChange={set('fontSize')} />
        </Row>
        <Row label="Line spacing" field="layout.lineSpacing" ctx={ctx} stacked>
          <Segmented label="Line spacing" value={nearestLineSpacing(layout.lineSpacing)} options={LINE_SPACINGS} onChange={(value) => set('lineSpacing')(Number(value))} />
        </Row>
        <Row label="Paragraphs" field="tokens.paragraphStyle" ctx={ctx}>
          <Segmented label="Paragraphs" className="w-[8.5rem]" value={tokens.paragraphStyle} options={[{ value: 'spaced', label: 'Spaced', title: 'A gap between paragraphs' }, { value: 'indented', label: 'Indented', title: 'A first-line indent, no gap' }]} onChange={token('paragraphStyle')} />
        </Row>
        <SwitchField label="Justify" field="layout.justify" ctx={ctx} checked={layout.justify} onChange={set('justify')} />
      </Group>

      <Group title="Headings" ctx={ctx} keys={['tokens.headingFont', 'tokens.typeScale', 'tokens.headingWeight', 'tokens.headingColor', 'tokens.headingStyle', 'tokens.headingCase', 'layout.headingNumbering']}>
        <Row label="Font" field="tokens.headingFont" ctx={ctx} styleValue={fontLabel(styleTokens.headingFont)}>
          <FontSelect label="Heading font" value={tokens.headingFont} fonts={THEME_TEXT_FONTS} onChange={(id) => token('headingFont')(id as StyleTokens['headingFont'])} />
        </Row>
        <Row label="Size" field="tokens.typeScale" ctx={ctx} stacked>
          <Segmented label="Heading size" value={tokens.typeScale} options={[{ value: 'compact', label: 'Small' }, { value: 'standard', label: 'Medium' }, { value: 'expressive', label: 'Large' }]} onChange={token('typeScale')} />
        </Row>
        <Row label="Weight" field="tokens.headingWeight" ctx={ctx}>
          <Segmented label="Heading weight" className="w-[8.5rem]" value={tokens.headingWeight} options={[{ value: 'regular', label: 'Regular' }, { value: 'bold', label: 'Bold' }]} onChange={token('headingWeight')} />
        </Row>
        <Row label="Case" field="tokens.headingCase" ctx={ctx}>
          <Segmented label="Heading case" className="w-[8.5rem]" value={tokens.headingCase} options={[{ value: 'normal', label: 'Normal' }, { value: 'small-caps', label: 'Small caps' }]} onChange={token('headingCase')} />
        </Row>
        <Row label="Color" field="tokens.headingColor" ctx={ctx}>
          <Segmented label="Heading color" className="w-[8.5rem]" value={tokens.headingColor} options={[{ value: 'ink', label: 'Text' }, { value: 'accent', label: 'Accent' }]} onChange={token('headingColor')} />
        </Row>
        <Row label="Decoration" field="tokens.headingStyle" ctx={ctx} stacked>
          <Segmented label="Heading decoration" value={tokens.headingStyle} options={[{ value: 'plain', label: 'None' }, { value: 'rule', label: 'Rule below', title: 'A hairline under chapters and sections' }, { value: 'bar', label: 'Accent bar', title: 'A short accent bar above sections' }]} onChange={token('headingStyle')} />
        </Row>
        <Row label="Numbering" field="layout.headingNumbering" ctx={ctx} styleValue={NUMBERING_LABELS[styleLayout.headingNumbering]}>
          <Select value={layout.headingNumbering} onValueChange={(value) => value && set('headingNumbering')(value as StyleLayout['headingNumbering'])}>
            <SelectTrigger size="sm" aria-label="Heading numbering" className={FIELD}>
              <SelectValue>{(value: string | null) => NUMBERING_LABELS[(value ?? 'off') as StyleLayout['headingNumbering']]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {HEADING_NUMBERING_OPTIONS.map((option) => <SelectItem key={option} value={option} className="text-xs">{NUMBERING_LABELS[option]}</SelectItem>)}
            </SelectContent>
          </Select>
        </Row>
      </Group>

      <Group title="Color" ctx={ctx} keys={['tokens.surface', 'tokens.accent']}>
        <Row label="Paper" field="tokens.surface" ctx={ctx} styleValue={SURFACES[styleTokens.surface].label}>
          <div className="flex gap-2" role="radiogroup" aria-label="Paper">
            {papers.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={tokens.surface === id}
                aria-label={SURFACES[id].label}
                title={SURFACES[id].label}
                onClick={() => token('surface')(id)}
                className={cn('size-[22px] cursor-pointer rounded-md shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)] outline-offset-2 dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]', tokens.surface === id && 'outline-[1.5px] outline-foreground outline-solid')}
                style={{ backgroundColor: SURFACES[id].bg }}
              />
            ))}
          </div>
        </Row>
        <Row label="Accent" field="tokens.accent" ctx={ctx} styleValue={styleTokens.accent} stacked>
          <AccentPicker value={tokens.accent} paper={surface.bg} paperName={surface.label.toLowerCase()} onChange={token('accent')} />
        </Row>
      </Group>

      <Group title="Page" ctx={ctx} keys={['layout.margin', 'layout.columns', 'layout.pageNumbers', 'layout.header', 'layout.headerSection', 'layout.footer', 'layout.chapterBreaks']}>
        <Row label="Margins" field="layout.margin" ctx={ctx} stacked>
          <Segmented label="Margins" value={layout.margin} options={[{ value: 'compact', label: 'Narrow', title: '1.5 cm' }, { value: 'normal', label: 'Normal', title: '2.5 cm' }, { value: 'wide', label: 'Wide', title: '3.5 cm' }]} onChange={set('margin')} />
        </Row>
        <Row label="Columns" field="layout.columns" ctx={ctx}>
          <Segmented label="Columns" className="w-[8.5rem]" value={String(layout.columns)} options={[{ value: '1', label: 'One' }, { value: '2', label: 'Two' }]} onChange={(value) => set('columns')(value === '2' ? 2 : 1)} />
        </Row>
        <SwitchField label="Page numbers" field="layout.pageNumbers" ctx={ctx} checked={layout.pageNumbers} onChange={set('pageNumbers')} />
        <SwitchField label="Running header" field="layout.header" ctx={ctx} checked={layout.header} onChange={set('header')} />
        {layout.header && <SwitchField label="Section name" field="layout.headerSection" ctx={ctx} nested checked={layout.headerSection} onChange={set('headerSection')} />}
        <SwitchField label="Footer" field="layout.footer" ctx={ctx} checked={layout.footer} onChange={set('footer')} />
        <SwitchField label="Chapters on new page" field="layout.chapterBreaks" ctx={ctx} checked={layout.chapterBreaks} onChange={set('chapterBreaks')} />
      </Group>

      <Group title="Elements" ctx={ctx} keys={['tokens.tableStyle', 'tokens.corners', 'tokens.spacing', 'tokens.monoFont', 'layout.equationNumbering']}>
        <Row label="Tables" field="tokens.tableStyle" ctx={ctx} stacked>
          <Segmented label="Tables" value={tokens.tableStyle} options={[{ value: 'minimal', label: 'Minimal' }, { value: 'lined', label: 'Lined' }, { value: 'striped', label: 'Striped' }, { value: 'grid', label: 'Grid' }]} onChange={token('tableStyle')} />
        </Row>
        <Row label="Spacing" field="tokens.spacing" ctx={ctx} stacked>
          <Segmented label="Spacing" value={tokens.spacing} options={[{ value: 'tight', label: 'Tight' }, { value: 'normal', label: 'Normal' }, { value: 'airy', label: 'Airy' }]} onChange={token('spacing')} />
        </Row>
        <Row label="Corners" field="tokens.corners" ctx={ctx} stacked>
          <Segmented label="Corners" value={tokens.corners} options={[{ value: 'square', label: 'Square' }, { value: 'soft', label: 'Soft' }, { value: 'round', label: 'Round' }]} onChange={token('corners')} />
        </Row>
        <Row label="Code font" field="tokens.monoFont" ctx={ctx} styleValue={fontLabel(styleTokens.monoFont)}>
          <FontSelect label="Code font" value={tokens.monoFont} fonts={THEME_MONO_FONTS} onChange={(id) => token('monoFont')(id as StyleTokens['monoFont'])} />
        </Row>
        <SwitchField label="Equation numbers" field="layout.equationNumbering" ctx={ctx} checked={layout.equationNumbering} onChange={set('equationNumbering')} />
      </Group>
    </div>
  );
}

function SwitchField({ label, field, ctx, checked, nested, onChange }: { label: string; field: string; ctx: Ctx; checked: boolean; nested?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Row label={label} field={field} ctx={ctx} nested={nested} htmlFor={`style-${field}`}>
      <Switch id={`style-${field}`} checked={checked} onCheckedChange={onChange} />
    </Row>
  );
}

/** Curated accents plus any color; colors too faint for the paper are shown but can't be picked. */
function AccentPicker({ value, paper, paperName, onChange }: { value: string; paper: string; paperName: string; onChange: (color: string) => void }) {
  const current = value.toLowerCase();
  const custom = !ACCENTS.includes(current as (typeof ACCENTS)[number]);
  const readable = (color: string) => contrastRatio(color, paper) >= MIN_ACCENT_CONTRAST;
  return (
    <div className="flex flex-wrap items-center gap-2 py-0.5" role="radiogroup" aria-label="Accent color">
      {ACCENTS.map((color) => {
        const ok = readable(color);
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={color === current}
            aria-label={color}
            disabled={!ok}
            title={ok ? color : `${color} is too faint on ${paperName} paper`}
            onClick={() => onChange(color)}
            className={cn(
              'size-[18px] cursor-pointer rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] outline-offset-2 transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:scale-100 dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]',
              color === current && 'outline-[1.5px] outline-foreground outline-solid hover:scale-100',
            )}
            style={{ backgroundColor: color }}
          />
        );
      })}
      <label
        title="Custom color"
        className={cn(
          'relative size-[18px] cursor-pointer overflow-hidden rounded-full outline-offset-2 transition-transform duration-150 hover:scale-110',
          custom && 'outline-[1.5px] outline-foreground outline-solid',
        )}
        style={{ background: custom ? current : 'conic-gradient(#e11d48, #d97706, #059669, #0ea5e9, #7c3aed, #e11d48)' }}
      >
        <input
          type="color"
          aria-label="Custom accent color"
          value={/^#[0-9a-f]{6}$/i.test(current) ? current : '#1d4ed8'}
          onChange={(event) => { if (readable(event.target.value)) onChange(event.target.value); }}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

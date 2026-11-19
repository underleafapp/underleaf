import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { CaretRightIcon, XIcon } from '@phosphor-icons/react';
import { PUBLISHING_TEMPLATES } from '@underleaf/document-core/publishing-templates';
import {
  contrastRatio,
  MIN_ACCENT_CONTRAST,
  resolveTheme,
  THEME_FONT_LABELS,
  THEME_PRESETS,
  SURFACES,
  type ThemeId,
} from '@underleaf/document-core/theme';

import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDocumentStore } from '@/editor/document/store';
import type { PublishingSettings } from '@/editor/document/schema';
import { FONT_CATALOG, FONT_CATEGORIES, FONT_CATEGORY_LABELS, fontIdForStoredValue } from '@/lib/fonts';
import { cn } from '@/lib/utils';
import { PanelField, PanelRow, PanelSection, PanelSwitch, Segmented, Stepper } from './page-settings-controls';

const FrontMatterDialog = lazy(() => import('@/features/front-matter/front-matter-dialog').then((module) => ({ default: module.FrontMatterDialog })));

const PANEL_OPEN_KEY = 'underleaf:page-settings-open';
/** Below this the panel would squeeze the page too far: it opens as a sheet instead. */
export const PAGE_SETTINGS_DOCK_QUERY = '(min-width: 1024px)';
/** Width the docked panel takes from the desk, for anything laid out beside it. */
export const PAGE_SETTINGS_PANEL_PX = 296;

const PAPER_SIZES = [
  { id: 'a4', label: 'A4', desc: '210 × 297 mm' },
  { id: 'us-letter', label: 'US Letter', desc: '8.5 × 11 in' },
  { id: 'legal', label: 'Legal', desc: '8.5 × 14 in' },
  { id: 'a3', label: 'A3', desc: '297 × 420 mm' },
  { id: 'a5', label: 'A5', desc: '148 × 210 mm' },
  { id: 'b5', label: 'B5', desc: '176 × 250 mm' },
] as const;

const MARGINS = [
  { value: 'compact', label: 'Narrow', title: '1.5 cm' },
  { value: 'normal', label: 'Normal', title: '2.5 cm' },
  { value: 'wide', label: 'Wide', title: '3.5 cm' },
] as const;

const LINE_SPACINGS = [
  { value: '0.5', label: 'Tight' },
  { value: '0.65', label: 'Normal' },
  { value: '0.8', label: 'Relaxed' },
  { value: '1', label: 'Double' },
] as const;

const HEADING_NUMBERING = [
  { id: 'off', label: 'None' },
  { id: '1', label: '1, 2, 3' },
  { id: '1.1', label: '1.1' },
  { id: '1.1.1', label: '1.1.1' },
  { id: 'I', label: 'I, II, III' },
  { id: 'I.1', label: 'I.1' },
  { id: 'a', label: 'a, b, c' },
  { id: 'a.1', label: 'a.1' },
] as const;

const ACCENTS = ['#1d4ed8', '#4f46e5', '#7c3aed', '#059669', '#0f766e', '#e11d48', '#9a3412', '#d97706', '#38bdf8', '#fbbf24', '#3f3f46', '#0f172a'] as const;

const FONT_SIZES = [9, 10, 10.5, 11, 12, 13, 14] as const;

/** Whether the page panel is shown, remembered between documents. Closed by default. */
export function usePageSettingsOpen(): [boolean, (next: boolean | ((current: boolean) => boolean)) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(PANEL_OPEN_KEY) === 'true';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(PANEL_OPEN_KEY, String(open));
    } catch {
      // Private windows: the choice lasts for this visit only.
    }
  }, [open]);
  return [open, setOpen];
}

type SetPublishing = (update: (previous: PublishingSettings) => PublishingSettings) => void;

/** Set one field, or remove it when `value` is undefined. */
function patch(setPublishing: SetPublishing, changes: Partial<Record<keyof PublishingSettings, unknown>>) {
  setPublishing((previous) => {
    const next: Record<string, unknown> = { ...previous, ...changes };
    for (const [key, value] of Object.entries(next)) if (value === undefined) delete next[key];
    return next as PublishingSettings;
  });
}

/**
 * Everything about how the document looks, in one place: theme, type, color,
 * page, numbering, running header and footer, and the title block. Every
 * control writes `publishing` on the document, so the page and the PDF change
 * together. Docked beside the page in a wide window, or the body of a sheet.
 */
export function PageSettingsPanel({ onClose, className, style }: { onClose?: () => void; className?: string; style?: CSSProperties }) {
  return (
    <aside
      aria-label="Page settings"
      style={style}
      className={cn('flex min-h-0 flex-col overflow-hidden rounded-2xl bg-background shadow-lg ring-1 ring-black/[0.06] dark:bg-neutral-900 dark:ring-white/[0.08]', className)}
    >
      <header className="flex shrink-0 items-center justify-between pt-3 pr-2 pb-0.5 pl-4">
        <h2 className="font-semibold text-[13px] tracking-[-0.01em]">Page</h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close page settings"
            title="Close"
            className="flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1 [mask-image:linear-gradient(to_bottom,transparent,black_14px)] [scrollbar-width:none]">
        <PageSettingsSections />
      </div>
    </aside>
  );
}

/** Selects and text fields in the panel: the same recessed track as the segmented controls. */
const FIELD = 'h-7 w-[8.5rem] rounded-lg border-0 bg-foreground/[0.045] px-2.5 text-[12px] shadow-none hover:bg-foreground/[0.07] focus:bg-foreground/[0.07] md:text-[12px] data-placeholder:text-foreground dark:bg-white/[0.06] dark:hover:bg-white/[0.09] [&_svg]:size-3';

export function PageSettingsSections() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const [frontMatterOpen, setFrontMatterOpen] = useState(false);
  const theme = resolveTheme(publishing);
  const preset = THEME_PRESETS.find((candidate) => candidate.id === theme.id) ?? THEME_PRESETS[0];

  const template = PUBLISHING_TEMPLATES.find((candidate) => Object.entries(candidate.publishing).every(([key, value]) => key === 'headingNumbering' || publishing[key] === value));
  const fontId = fontIdForStoredValue(publishing.fontFamily) ?? '';
  const themeFontLabel = THEME_FONT_LABELS[theme.tokens.bodyFont] ?? theme.tokens.bodyFont;
  const accent = theme.accent.toLowerCase();
  // Colors that would be unreadable on this page are not offered at all.
  const accents = ACCENTS.filter((color) => contrastRatio(color, theme.bg) >= MIN_ACCENT_CONTRAST);
  const frontMatter = publishing.frontMatter as { title?: string } | undefined;

  return (
    <>
      <PanelSection title="Style">
        <div className="grid grid-cols-4 gap-x-2 gap-y-2.5 px-1">
          {THEME_PRESETS.map((candidate) => (
            <ThemeTile
              key={candidate.id}
              id={candidate.id}
              selected={theme.id === candidate.id}
              onSelect={() => patch(setPublishing, { theme: candidate.id === 'classic' ? undefined : candidate.id, style: undefined, accentColor: undefined, fontFamily: undefined })}
            />
          ))}
        </div>
        <p className="mt-1.5 px-1 text-[11.5px] text-muted-foreground leading-snug">{preset.description}</p>
      </PanelSection>

      <PanelSection title="Text">
        <PanelRow label="Font">
          <Select value={fontId} onValueChange={(value) => patch(setPublishing, { fontFamily: value || undefined })}>
            <SelectTrigger size="sm" aria-label="Font" className={FIELD}>
              <SelectValue>
                {(value: string | null) => {
                  const font = FONT_CATALOG.find((candidate) => candidate.id === value);
                  return <span className="truncate" style={{ fontFamily: fontStack(font?.id ?? theme.tokens.bodyFont) }}>{font ? font.family : themeFontLabel}</span>;
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false} className="max-h-80">
              <SelectGroup>
                <SelectItem value="" className="text-xs">Theme font ({themeFontLabel})</SelectItem>
              </SelectGroup>
              {FONT_CATEGORIES.map((category) => (
                <SelectGroup key={category}>
                  <SelectLabel>{FONT_CATEGORY_LABELS[category]}</SelectLabel>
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
            value={String(publishing.lineSpacing ?? 0.65)}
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
                onClick={() => patch(setPublishing, { accentColor: undefined, style: { ...(publishing.style ?? {}), accent: color } })}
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

      <PanelSection title="Layout">
        <PanelField label="Template">
          <Segmented
            label="Page template"
            value={template?.id}
            options={PUBLISHING_TEMPLATES.map((candidate) => ({ value: candidate.id, label: candidate.id === 'conference' ? 'Conference' : candidate.label, title: candidate.description }))}
            onChange={(id) => {
              const selected = PUBLISHING_TEMPLATES.find((candidate) => candidate.id === id);
              // A null value removes the setting (article drops the numbering conference added).
              if (selected) patch(setPublishing, Object.fromEntries(Object.entries(selected.publishing).map(([key, value]) => [key, value ?? undefined])));
            }}
          />
        </PanelField>
        <PanelRow label="Paper">
          <Select value={publishing.paperSize ?? 'a4'} onValueChange={(paperSize) => paperSize && patch(setPublishing, { paperSize })}>
            <SelectTrigger size="sm" aria-label="Paper size" className={FIELD}>
              <SelectValue>{(value: string | null) => PAPER_SIZES.find((paper) => paper.id === value)?.label ?? value}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {PAPER_SIZES.map((paper) => (
                <SelectItem key={paper.id} value={paper.id} className="text-xs">
                  {paper.label}
                  <span className="ml-auto pl-3 text-[11px] text-muted-foreground">{paper.desc}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PanelRow>
        <PanelField label="Margins">
          <Segmented label="Margins" value={publishing.margin ?? 'normal'} options={MARGINS} onChange={(margin) => patch(setPublishing, { margin })} />
        </PanelField>
        <PanelRow label="Columns">
          <Segmented
            label="Columns"
            className="w-[8.5rem]"
            value={String(publishing.columns ?? 1)}
            options={[{ value: '1', label: 'One' }, { value: '2', label: 'Two' }]}
            onChange={(value) => patch(setPublishing, { columns: value === '2' ? 2 : 1 })}
          />
        </PanelRow>
      </PanelSection>

      <PanelSection title="Numbering">
        <PanelRow label="Headings">
          <Select value={publishing.headingNumbering ?? 'off'} onValueChange={(value) => value && patch(setPublishing, { headingNumbering: value === 'off' ? undefined : value })}>
            <SelectTrigger size="sm" aria-label="Heading numbering" className={FIELD}>
              <SelectValue>{(value: string | null) => HEADING_NUMBERING.find((option) => option.id === value)?.label ?? 'None'}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {HEADING_NUMBERING.map((option) => (
                <SelectItem key={option.id} value={option.id} className="text-xs">{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PanelRow>
        <SwitchRow id="page-equations" label="Equations" checked={publishing.equationNumbering !== false} onChange={(on) => patch(setPublishing, { equationNumbering: on ? undefined : false })} />
        <SwitchRow id="page-chapters" label="Chapters on new page" checked={publishing.chapterBreaks === true} onChange={(chapterBreaks) => patch(setPublishing, { chapterBreaks })} />
      </PanelSection>

      <PanelSection title="Header & footer">
        <SwitchRow id="page-numbers" label="Page numbers" checked={publishing.pageNumbers !== false} onChange={(pageNumbers) => patch(setPublishing, { pageNumbers })} />
        <SwitchRow id="page-header" label="Running header" checked={publishing.header === true} onChange={(header) => patch(setPublishing, { header })} />
        {publishing.header === true && (
          <SwitchRow id="page-header-section" label="Section name" nested checked={publishing.headerSection === true} onChange={(headerSection) => patch(setPublishing, { headerSection })} />
        )}
        <SwitchRow id="page-footer" label="Footer" checked={publishing.footer !== false} onChange={(footer) => patch(setPublishing, { footer })} />
        {publishing.footer !== false && (
          <TextSetting id="page-footer-text" label="Footer text" nested placeholder="Confidential" maxLength={120} value={publishing.footerText} onCommit={(footerText) => patch(setPublishing, { footerText })} />
        )}
        <TextSetting id="page-watermark" label="Watermark" placeholder="DRAFT" maxLength={24} value={publishing.watermark} onCommit={(watermark) => patch(setPublishing, { watermark })} />
      </PanelSection>

      <PanelSection title="Title block">
        <button
          type="button"
          onClick={() => setFrontMatterOpen(true)}
          className="flex min-h-8 cursor-pointer items-center justify-between gap-3 rounded-lg px-1 text-left transition-colors hover:bg-foreground/[0.04]"
        >
          <span className="shrink-0 text-[12.5px] text-foreground/85">Title & authors</span>
          <span className="flex min-w-0 items-center gap-1 text-[12px] text-muted-foreground">
            <span className="truncate">{frontMatter ? (frontMatter.title || 'Set') : 'Add'}</span>
            <CaretRightIcon className="size-3 shrink-0" />
          </span>
        </button>
      </PanelSection>

      {frontMatterOpen && (
        <Suspense fallback={null}>
          <FrontMatterDialog open={frontMatterOpen} onOpenChange={setFrontMatterOpen} />
        </Suspense>
      )}
    </>
  );
}

/** A tiny page in the theme's paper, heading face and accent; the name sits underneath. */
function ThemeTile({ id, selected, onSelect }: { id: ThemeId; selected: boolean; onSelect: () => void }) {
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
        <span className="text-[16px] leading-none" style={{ fontFamily: fontStack(preset.tokens.headingFont), fontWeight: preset.tokens.headingWeight === 'bold' ? 600 : 400 }}>Aa</span>
        <span className="absolute right-1.5 bottom-1.5 size-[5px] rounded-full" style={{ backgroundColor: preset.tokens.accent }} />
      </span>
      <span className={cn('max-w-full truncate text-[10.5px] leading-none transition-colors', selected ? 'font-medium text-foreground' : 'text-muted-foreground group-hover:text-foreground')}>{preset.label}</span>
    </button>
  );
}

/** A catalog font with a generic fallback, so a face not yet loaded still reads as serif or sans. */
function fontStack(id: string): string {
  const font = FONT_CATALOG.find((candidate) => candidate.id === id);
  const family = font?.family ?? THEME_FONT_LABELS[id] ?? id;
  return `"${family}", ${font?.category === 'sans' ? 'sans-serif' : 'serif'}`;
}

function SwitchRow({ id, label, checked, nested, onChange }: { id: string; label: string; checked: boolean; nested?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <PanelRow label={label} htmlFor={id} nested={nested}>
      <PanelSwitch id={id} checked={checked} onCheckedChange={onChange} />
    </PanelRow>
  );
}

/** A short text setting, written when the field loses focus or on Enter so typing is one undo step. */
function TextSetting({ id, label, placeholder, maxLength, value, nested, onCommit }: {
  id: string;
  label: string;
  placeholder: string;
  maxLength: number;
  value: string | undefined;
  nested?: boolean;
  onCommit: (value: string | undefined) => void;
}) {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => setDraft(value ?? ''), [value]);
  const commit = () => {
    const next = draft.trim() || undefined;
    if (next !== value) onCommit(next);
  };
  return (
    <PanelRow label={label} htmlFor={id} nested={nested}>
      <Input
        id={id}
        value={draft}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }}
        className={cn(FIELD, 'placeholder:text-muted-foreground/60')}
      />
    </PanelRow>
  );
}

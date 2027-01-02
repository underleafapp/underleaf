import { HEADING_NUMBERING_OPTIONS } from '@underleaf/document-core/style';
import { SURFACES, type SurfaceId } from '@underleaf/document-core/theme';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { UseAsDefault } from '@/features/settings/new-document-settings';
import { useDocumentStore } from '@/editor/document/store';
import { AccentPicker, FONT_SIZES, FontSelect, useDocumentLook } from './look-controls';
import { HeaderFooterSection, PageSection } from './page-section';
import { FIELD, PanelField, PanelRow, PanelSection, Stepper } from '@/components/ui/inspector';
import { patch, SwitchRow, type SetPublishing } from './page-settings-controls';

const LINE_SPACINGS = [
  { value: '0.5', label: 'Tight' },
  { value: '0.65', label: 'Normal' },
  { value: '0.8', label: 'Relaxed' },
  { value: '1', label: 'Double' },
] as const;
/** Light pages people pick; a dark page from an older document is listed while it is in use. */
const LIGHT_SURFACES: SurfaceId[] = ['white', 'ivory', 'mist'];
const TABLE_STYLES = [
  { value: 'minimal', label: 'Minimal' },
  { value: 'lined', label: 'Lined' },
  { value: 'striped', label: 'Striped' },
  { value: 'grid', label: 'Grid' },
] as const;
const NUMBERING_LABELS: Record<(typeof HEADING_NUMBERING_OPTIONS)[number], string> = {
  off: 'None', '1': '1, 2, 3', '1.1': '1.1', '1.1.1': '1.1.1', I: 'I, II, III', 'I.1': 'I.1', a: 'a, b, c', 'a.1': 'a.1',
};

/** Older documents use spacings between the steps (0.55); the closest step is shown. */
function nearestLineSpacing(value: number): string {
  return LINE_SPACINGS.reduce((best, option) => (Math.abs(Number(option.value) - value) < Math.abs(Number(best.value) - value) ? option : best)).value;
}

/**
 * Everything that applies to the whole document, in plain sections: text,
 * color, headings, tables, the page, and its header and footer. Each change
 * writes `publishing`, so the page and the PDF change together.
 */
export function DocumentTab() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const { values, change } = useDocumentLook();
  const { tokens, layout } = values;
  const surfaces = LIGHT_SURFACES.includes(tokens.surface) ? LIGHT_SURFACES : [...LIGHT_SURFACES, tokens.surface];

  return (
    <>
      <PanelSection title="Text">
        <PanelRow label="Headings">
          <FontSelect
            kind="headingFont"
            value={tokens.headingFont}
            onChange={(headingFont) => change({ tokens: { headingFont: headingFont as typeof tokens.headingFont } })}
          />
        </PanelRow>
        <PanelRow label="Body">
          <FontSelect
            kind="bodyFont"
            value={tokens.bodyFont}
            onChange={(bodyFont) => change({ tokens: { bodyFont: bodyFont as typeof tokens.bodyFont } })}
          />
        </PanelRow>
        <PanelRow label="Size">
          <Stepper label="Font size" value={layout.fontSize} steps={FONT_SIZES} format={(value) => `${value} pt`} onChange={(fontSize) => change({ layout: { fontSize } })} />
        </PanelRow>
        <PanelField label="Line spacing">
          <Segmented label="Line spacing" value={nearestLineSpacing(layout.lineSpacing)} options={LINE_SPACINGS} onChange={(value) => change({ layout: { lineSpacing: Number(value) } })} />
        </PanelField>
        <PanelField label="Space between blocks">
          <Segmented
            label="Space between blocks"
            value={tokens.spacing}
            options={[{ value: 'tight', label: 'Less' }, { value: 'normal', label: 'Normal' }, { value: 'airy', label: 'More' }]}
            onChange={(spacing) => change({ tokens: { spacing } })}
          />
        </PanelField>
        <SwitchRow id="doc-justify" label="Justify text" checked={publishing.justify === true} onChange={(justify) => patch(setPublishing, { justify })} />
      </PanelSection>

      <PanelSection title="Color">
        <PanelRow label="Accent">
          <AccentPicker value={tokens.accent} pageColor={SURFACES[tokens.surface].bg} onChange={(accent) => change({ tokens: { accent } })} />
        </PanelRow>
        <PanelRow label="Page">
          <Select value={tokens.surface} onValueChange={(surface) => surface && change({ tokens: { surface: surface as SurfaceId } })}>
            <SelectTrigger size="sm" aria-label="Page color" className={FIELD}>
              <SelectValue>{(value: string | null) => <SurfaceLabel id={(value ?? 'white') as SurfaceId} />}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {surfaces.map((id) => <SelectItem key={id} value={id} className="text-xs"><SurfaceLabel id={id} /></SelectItem>)}
            </SelectContent>
          </Select>
        </PanelRow>
      </PanelSection>

      <PanelSection title="Headings">
        <PanelField label="Size">
          <Segmented
            label="Heading size"
            value={tokens.typeScale}
            options={[{ value: 'compact', label: 'Small' }, { value: 'standard', label: 'Medium' }, { value: 'expressive', label: 'Large' }]}
            onChange={(typeScale) => change({ tokens: { typeScale } })}
          />
        </PanelField>
        <PanelRow label="Weight">
          <Segmented
            label="Heading weight"
            className="w-[8.5rem]"
            value={tokens.headingWeight}
            options={[{ value: 'regular', label: 'Regular' }, { value: 'bold', label: 'Bold' }]}
            onChange={(headingWeight) => change({ tokens: { headingWeight } })}
          />
        </PanelRow>
        <PanelRow label="Color">
          <Segmented
            label="Heading color"
            className="w-[8.5rem]"
            value={tokens.headingColor}
            options={[{ value: 'ink', label: 'Text' }, { value: 'accent', label: 'Accent' }]}
            onChange={(headingColor) => change({ tokens: { headingColor } })}
          />
        </PanelRow>
        <PanelRow label="Heading rule">
          <Segmented
            label="Heading style"
            className="w-[10.5rem]"
            value={tokens.headingStyle}
            options={[{ value: 'plain', label: 'None' }, { value: 'rule', label: 'Line' }, { value: 'bar', label: 'Bar' }]}
            onChange={(headingStyle) => change({ tokens: { headingStyle } })}
          />
        </PanelRow>
        <SwitchRow id="doc-small-caps" label="Small capitals" checked={tokens.headingCase === 'small-caps'} onChange={(on) => change({ tokens: { headingCase: on ? 'small-caps' : 'normal' } })} />
        <PanelRow label="Numbering">
          <Select value={publishing.headingNumbering ?? 'off'} onValueChange={(value) => value && patch(setPublishing, { headingNumbering: value === 'off' ? undefined : value })}>
            <SelectTrigger size="sm" aria-label="Heading numbering" className={FIELD}>
              <SelectValue>{(value: string | null) => NUMBERING_LABELS[(value ?? 'off') as keyof typeof NUMBERING_LABELS] ?? 'None'}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {HEADING_NUMBERING_OPTIONS.map((option) => <SelectItem key={option} value={option} className="text-xs">{NUMBERING_LABELS[option]}</SelectItem>)}
            </SelectContent>
          </Select>
        </PanelRow>
        <SwitchRow id="doc-chapters" label="Chapters start a new page" checked={publishing.chapterBreaks === true} onChange={(chapterBreaks) => patch(setPublishing, { chapterBreaks })} />
      </PanelSection>

      <PanelSection title="Tables and shapes">
        <PanelRow label="Tables">
          <Select value={tokens.tableStyle} onValueChange={(tableStyle) => tableStyle && change({ tokens: { tableStyle: tableStyle as typeof tokens.tableStyle } })}>
            <SelectTrigger size="sm" aria-label="Table style" className={FIELD}>
              <SelectValue>{(value: string | null) => TABLE_STYLES.find((style) => style.value === value)?.label ?? value}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {TABLE_STYLES.map((style) => <SelectItem key={style.value} value={style.value} className="text-xs">{style.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </PanelRow>
        <PanelRow label="Corners">
          <Segmented
            label="Corners"
            className="w-[11rem]"
            value={tokens.corners}
            options={[{ value: 'square', label: 'Square' }, { value: 'soft', label: 'Soft' }, { value: 'round', label: 'Round' }]}
            onChange={(corners) => change({ tokens: { corners } })}
          />
        </PanelRow>
      </PanelSection>

      <PageSection />
      <HeaderFooterSection />
      <UseAsDefault publishing={publishing} />
    </>
  );
}

function SurfaceLabel({ id }: { id: SurfaceId }) {
  const surface = SURFACES[id];
  return (
    <span className="flex items-center gap-2">
      <span className="ui-swatch size-3 shrink-0 rounded-full" style={{ backgroundColor: surface.bg }} />
      {surface.label}
    </span>
  );
}

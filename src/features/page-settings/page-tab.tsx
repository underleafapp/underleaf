import { lazy, Suspense, useState } from 'react';
import { CaretRightIcon } from '@phosphor-icons/react';
import { PUBLISHING_TEMPLATES } from '@underleaf/document-core/publishing-templates';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { useDocumentStore } from '@/editor/document/store';
import { FIELD, PanelField, PanelRow, PanelSection, patch, SwitchRow, TextSetting, type SetPublishing } from './page-settings-controls';

const FrontMatterDialog = lazy(() => import('@/features/front-matter/front-matter-dialog').then((module) => ({ default: module.FrontMatterDialog })));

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

/** Paper, numbering, running header and footer, and the title block. */
export function PageTab() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const [frontMatterOpen, setFrontMatterOpen] = useState(false);
  // An unset value is the default, which is the article template's.
  const article = PUBLISHING_TEMPLATES[0].publishing as Record<string, unknown>;
  const template = PUBLISHING_TEMPLATES.find((candidate) => Object.entries(candidate.publishing).every(([key, value]) => key === 'headingNumbering' || (publishing[key] ?? article[key]) === value));
  const frontMatter = publishing.frontMatter as { title?: string } | undefined;

  return (
    <>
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
                  <span className="ml-auto pl-3 text-2xs text-muted-foreground">{paper.desc}</span>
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
          className="flex min-h-8 cursor-pointer items-center justify-between gap-3 rounded-lg px-1 text-left transition-colors hover:bg-fill-hover"
        >
          <span className="shrink-0 text-ui text-foreground/85">Title & authors</span>
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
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

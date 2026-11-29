import { lazy, Suspense, useState } from 'react';
import { CaretRightIcon } from '@phosphor-icons/react';
import { HEADING_NUMBERING_OPTIONS } from '@underleaf/document-core/style';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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

const NUMBERING_LABELS: Record<(typeof HEADING_NUMBERING_OPTIONS)[number], string> = {
  off: 'None', '1': '1, 2, 3', '1.1': '1.1', '1.1.1': '1.1.1', I: 'I, II, III', 'I.1': 'I.1', a: 'a, b, c', 'a.1': 'a.1',
};

/**
 * The page this document is set on: paper, margins, columns and heading
 * numbers in view, and the rest (header, footer, watermark, title block,
 * chapter breaks, justification) one click away. None of it is part of a
 * style, so changing it never marks the style edited.
 */
export function PageSection() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;

  return (
    <PanelSection title="Page">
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
        <Segmented
          label="Margins"
          value={publishing.margin ?? 'normal'}
          options={[{ value: 'compact', label: 'Narrow', title: '1.5 cm' }, { value: 'normal', label: 'Normal', title: '2.5 cm' }, { value: 'wide', label: 'Wide', title: '3.5 cm' }]}
          onChange={(margin) => patch(setPublishing, { margin })}
        />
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
      <PanelRow label="Numbered headings">
        <Select value={publishing.headingNumbering ?? 'off'} onValueChange={(value) => value && patch(setPublishing, { headingNumbering: value === 'off' ? undefined : value })}>
          <SelectTrigger size="sm" aria-label="Heading numbering" className={FIELD}>
            <SelectValue>{(value: string | null) => NUMBERING_LABELS[(value ?? 'off') as keyof typeof NUMBERING_LABELS] ?? 'None'}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end" alignItemWithTrigger={false}>
            {HEADING_NUMBERING_OPTIONS.map((option) => <SelectItem key={option} value={option} className="text-xs">{NUMBERING_LABELS[option]}</SelectItem>)}
          </SelectContent>
        </Select>
      </PanelRow>
      <MorePageSettings />
    </PanelSection>
  );
}

/** Header, footer, watermark, title block and the rarer layout switches, in one popover. */
function MorePageSettings() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const [frontMatterOpen, setFrontMatterOpen] = useState(false);
  const frontMatter = publishing.frontMatter as { title?: string } | undefined;
  const summary = [
    publishing.pageNumbers !== false && 'page numbers',
    publishing.header === true && 'header',
    publishing.footerText && 'footer',
    publishing.watermark && 'watermark',
  ].filter(Boolean).join(', ');

  return (
    <>
      <Popover>
        <PopoverTrigger
          render={
            <button type="button" className="flex min-h-8 cursor-pointer items-center justify-between gap-3 rounded-lg px-1 text-left transition-colors hover:bg-fill-hover" />
          }
        >
          <span className="shrink-0 text-ui text-foreground/85">Header, footer and more</span>
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <span className="truncate first-letter:uppercase">{summary || 'None'}</span>
            <CaretRightIcon className="size-3 shrink-0" />
          </span>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-80 flex-col gap-1 p-2">
          <SwitchRow id="page-numbers" label="Page numbers" checked={publishing.pageNumbers !== false} onChange={(pageNumbers) => patch(setPublishing, { pageNumbers })} />
          <SwitchRow id="page-header" label="Running header" checked={publishing.header === true} onChange={(header) => patch(setPublishing, { header })} />
          {publishing.header === true && (
            <>
              <TextSetting id="page-header-text" label="Text" nested placeholder="Title" maxLength={120} value={publishing.headerText} onCommit={(headerText) => patch(setPublishing, { headerText })} />
              <SwitchRow id="page-header-section" label="Section name" nested checked={publishing.headerSection === true} onChange={(headerSection) => patch(setPublishing, { headerSection })} />
            </>
          )}
          <TextSetting id="page-footer-text" label="Footer text" placeholder="Confidential" maxLength={120} value={publishing.footerText} onCommit={(footerText) => patch(setPublishing, { footerText, footer: undefined })} />
          <TextSetting id="page-watermark" label="Watermark" placeholder="DRAFT" maxLength={24} value={publishing.watermark} onCommit={(watermark) => patch(setPublishing, { watermark })} />
          <div className="my-1 h-px bg-border/60" />
          <SwitchRow id="page-justify" label="Justify text" checked={publishing.justify === true} onChange={(justify) => patch(setPublishing, { justify })} />
          <SwitchRow id="page-chapters" label="Chapters start a new page" checked={publishing.chapterBreaks === true} onChange={(chapterBreaks) => patch(setPublishing, { chapterBreaks })} />
          <div className="my-1 h-px bg-border/60" />
          <button
            type="button"
            onClick={() => setFrontMatterOpen(true)}
            className="flex min-h-8 cursor-pointer items-center justify-between gap-3 rounded-lg px-1 text-left transition-colors hover:bg-fill-hover"
          >
            <span className="shrink-0 text-ui text-foreground/85">Title and authors</span>
            <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
              <span className="truncate">{frontMatter ? (frontMatter.title || 'Set') : 'Add'}</span>
              <CaretRightIcon className="size-3 shrink-0" />
            </span>
          </button>
        </PopoverContent>
      </Popover>
      {frontMatterOpen && (
        <Suspense fallback={null}>
          <FrontMatterDialog open={frontMatterOpen} onOpenChange={setFrontMatterOpen} />
        </Suspense>
      )}
    </>
  );
}

import { lazy, Suspense, useState } from 'react';
import { CaretRightIcon } from '@underleaf/document-export/product-icons';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Segmented } from '@/components/ui/segmented';
import { useDocumentStore } from '@/editor/document/store';
import { FIELD, PanelField, PanelRow, PanelSection } from '@/components/ui/inspector';
import { patch, SwitchRow, TextSetting, type SetPublishing } from './page-settings-controls';
import { useEditorRef } from 'platejs/react';
import { addTitleBlock } from '@/components/editor/opener-transforms';
import { hasTitleBlock } from '@/features/front-matter/title-block-sheet';
import { usePageViewMode } from '@/features/page-view/view-mode-store';

const FrontMatterDialog = lazy(() => import('@/features/front-matter/front-matter-dialog').then((module) => ({ default: module.FrontMatterDialog })));

const PAPER_SIZES = [
  { id: 'a4', label: 'A4', desc: '210 × 297 mm' },
  { id: 'us-letter', label: 'US Letter', desc: '8.5 × 11 in' },
  { id: 'legal', label: 'Legal', desc: '8.5 × 14 in' },
  { id: 'a3', label: 'A3', desc: '297 × 420 mm' },
  { id: 'a5', label: 'A5', desc: '148 × 210 mm' },
  { id: 'b5', label: 'B5', desc: '176 × 250 mm' },
] as const;

/** The sheet this document is set on: paper, margins and columns. */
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
    </PanelSection>
  );
}

/** What repeats on every page (numbers, running header, footer, watermark) and the title block. */
export function HeaderFooterSection() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const [frontMatterOpen, setFrontMatterOpen] = useState(false);
  const frontMatter = publishing.frontMatter as { title?: string } | undefined;
  const editor = useEditorRef();
  const documentTitle = useDocumentStore((s) => s.title);
  const continuous = usePageViewMode((s) => s.mode) === 'continuous';

  return (
    <PanelSection title="Header and footer">
      {continuous && <p className="px-1 pb-1 text-xs text-muted-foreground">These show on pages and in the PDF, not in the continuous view.</p>}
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
      <button
        type="button"
        onClick={() => {
          // A document has a cover or a title block: adding the title block here takes the cover's place.
          if (!hasTitleBlock(publishing.frontMatter)) addTitleBlock(editor, documentTitle);
          setFrontMatterOpen(true);
        }}
        className="ui-focus flex min-h-8 cursor-default items-center justify-between gap-3 rounded-md px-1 text-left transition-colors hover:bg-fill-hover"
      >
        <span className="shrink-0 text-ui text-foreground/85">Title and authors</span>
        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          <span className="truncate">{frontMatter ? (frontMatter.title || 'Set') : 'Add'}</span>
          <CaretRightIcon className="size-3 shrink-0" />
        </span>
      </button>
      {frontMatterOpen && (
        <Suspense fallback={null}>
          <FrontMatterDialog open={frontMatterOpen} onOpenChange={setFrontMatterOpen} />
        </Suspense>
      )}
    </PanelSection>
  );
}

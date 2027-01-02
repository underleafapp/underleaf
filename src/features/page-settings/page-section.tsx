import { lazy, Suspense, useState } from 'react';
import { CaretRightIcon } from '@underleaf/document-export/product-icons';

import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { useDocumentStore } from '@/editor/document/store';
import { PanelField, PanelRow, PanelSection } from '@/components/ui/inspector';
import { patch, SwitchRow, TextSetting, type SetPublishing } from './page-settings-controls';
import { PaperSelect } from './paper-select';
import { useEditorRef } from 'platejs/react';
import { addTitleBlock } from '@/components/editor/opener-transforms';
import { isCoverBlock } from '@underleaf/document-core/opener';
import { hasTitleBlock } from '@/features/front-matter/title-block-sheet';
import { usePageViewMode } from '@/features/page-view/view-mode-store';
import { confirmAction } from '@/lib/native-ui';

const FrontMatterDialog = lazy(() => import('@/features/front-matter/front-matter-dialog').then((module) => ({ default: module.FrontMatterDialog })));

/** The sheet this document is set on: paper, margins and columns. */
export function PageSection() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;

  return (
    <PanelSection title="Page">
      <PanelRow label="Paper">
        <PaperSelect value={publishing.paperSize} onChange={(paperSize) => patch(setPublishing, { paperSize })} />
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
      <SwitchRow id="page-numbers" label="Page numbers" checked={publishing.pageNumbers ?? publishing.maxPages !== 1} onChange={(pageNumbers) => patch(setPublishing, { pageNumbers })} />
      <SwitchRow id="page-header" label="Running header" checked={publishing.header === true} onChange={(header) => patch(setPublishing, { header })} />
      {publishing.header === true && (
        <>
          <TextSetting id="page-header-text" label="Text" nested placeholder="Title" maxLength={120} value={publishing.headerText} onCommit={(headerText) => patch(setPublishing, { headerText })} />
          <SwitchRow id="page-header-section" label="Section name" nested checked={publishing.headerSection === true} onChange={(headerSection) => patch(setPublishing, { headerSection })} />
        </>
      )}
      <TextSetting id="page-footer-text" label="Footer text" placeholder="Confidential" maxLength={120} value={publishing.footerText} onCommit={(footerText) => patch(setPublishing, { footerText, footer: undefined })} />
      <TextSetting id="page-watermark" label="Watermark" placeholder="DRAFT" maxLength={24} value={publishing.watermark} onCommit={(watermark) => patch(setPublishing, { watermark })} />
      <Button
        type="button"
        variant="ghost"
        onClick={() => {
          // A document has a cover or a title block: adding the title block here takes the cover's place.
          if (!hasTitleBlock(publishing.frontMatter)) {
            const hasCover = editor.children.some(isCoverBlock) || (publishing.coverPage as { enabled?: boolean } | undefined)?.enabled === true;
            if (hasCover) {
              void confirmAction({
                title: 'Replace cover page?',
                message: 'A document can open with either a cover page or a title block. Continuing replaces the cover page with a title block.',
                confirm: 'Replace',
              }).then((ok) => {
                if (!ok) return;
                addTitleBlock(editor, documentTitle);
                setFrontMatterOpen(true);
              });
              return;
            }
            addTitleBlock(editor, documentTitle);
          }
          setFrontMatterOpen(true);
        }}
        className="h-auto min-h-8 w-full justify-between gap-3 px-1 py-0 text-left font-normal"
      >
        <span className="shrink-0 text-ui text-foreground/85">Title and authors</span>
        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          <span className="truncate">{frontMatter ? (frontMatter.title || 'Set') : 'Add'}</span>
          <CaretRightIcon className="size-3 shrink-0" />
        </span>
      </Button>
      {frontMatterOpen && (
        <Suspense fallback={null}>
          <FrontMatterDialog open={frontMatterOpen} onOpenChange={setFrontMatterOpen} />
        </Suspense>
      )}
    </PanelSection>
  );
}

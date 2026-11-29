import { lazy, Suspense, useEffect, useState } from 'react';
import { CaretRightIcon } from '@phosphor-icons/react';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDocumentStore } from '@/editor/document/store';
import { StyleCard } from '@/features/styles/style-card';
import { StyleControls } from '@/features/styles/style-controls';
import { useStyleLibrary } from '@/features/styles/style-library';
import { useDocumentStyle } from '@/features/styles/use-document-style';
import { FIELD, PanelRow, PanelSection, patch, TextSetting, type SetPublishing } from './page-settings-controls';

const FrontMatterDialog = lazy(() => import('@/features/front-matter/front-matter-dialog').then((module) => ({ default: module.FrontMatterDialog })));

const PAPER_SIZES = [
  { id: 'a4', label: 'A4', desc: '210 × 297 mm' },
  { id: 'us-letter', label: 'US Letter', desc: '8.5 × 11 in' },
  { id: 'legal', label: 'Legal', desc: '8.5 × 14 in' },
  { id: 'a3', label: 'A3', desc: '297 × 420 mm' },
  { id: 'a5', label: 'A5', desc: '148 × 210 mm' },
  { id: 'b5', label: 'B5', desc: '176 × 250 mm' },
] as const;

/**
 * The document's style and everything that sets how it looks: the style it
 * follows (with its changes), every primitive behind it, and below a line,
 * the settings that belong to this document only and are never saved in a style.
 */
export function StyleTab() {
  const documentStyle = useDocumentStyle();
  const load = useStyleLibrary((s) => s.load);
  const status = useStyleLibrary((s) => s.status);
  useEffect(() => { if (status === 'idle') void load(); }, [load, status]);
  const { values, style, changed, change, reset } = documentStyle;

  return (
    <>
      <StyleCard documentStyle={documentStyle} />
      <StyleControls
        tokens={values.tokens}
        layout={values.layout}
        styleTokens={style.values.tokens}
        styleLayout={style.values.layout}
        changed={changed}
        onChange={change}
        onReset={reset}
      />
      <DocumentSettings />
    </>
  );
}

/** Paper, title block and page text: kept with the document, never in a style. */
function DocumentSettings() {
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const [frontMatterOpen, setFrontMatterOpen] = useState(false);
  const frontMatter = publishing.frontMatter as { title?: string } | undefined;

  return (
    <div className="mt-2">
      <PanelSection title="This document">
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
        {publishing.header === true && (
          <TextSetting id="page-header-text" label="Header text" placeholder="Title" maxLength={120} value={publishing.headerText} onCommit={(headerText) => patch(setPublishing, { headerText })} />
        )}
        {publishing.footer !== false && (
          <TextSetting id="page-footer-text" label="Footer text" placeholder="Confidential" maxLength={120} value={publishing.footerText} onCommit={(footerText) => patch(setPublishing, { footerText })} />
        )}
        <TextSetting id="page-watermark" label="Watermark" placeholder="DRAFT" maxLength={24} value={publishing.watermark} onCommit={(watermark) => patch(setPublishing, { watermark })} />
      </PanelSection>
      {frontMatterOpen && (
        <Suspense fallback={null}>
          <FrontMatterDialog open={frontMatterOpen} onOpenChange={setFrontMatterOpen} />
        </Suspense>
      )}
    </div>
  );
}

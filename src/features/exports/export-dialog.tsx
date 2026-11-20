'use client';

import * as React from 'react';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import { CheckIcon, CopyIcon, DownloadSimpleIcon, SpinnerGapIcon } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { stripTransientEditorNodes } from '@/editor/document/document-persistence-utils';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/segmented';
import { buildPrintView, printDocument } from '@/editor/export/print/print-view';
import { underleafMarkdown } from '@/editor/export/markdown';
import { plateToHtml } from '@/editor/export/html';
import { createExportJob } from '@/editor/export/export-job';
import { useDocumentStore } from '@/editor/document/store';
import { downloadBlob } from '@/lib/file-download';
import { checkDocxExport } from '@/lib/payments';
import { Analytics, trackEvent } from '@/lib/analytics';
import { copyText } from '@/lib/clipboard';
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from '@/lib/fonts';
import { PrintFrame } from '@/components/print-frame';
import { hasUploadingImages, useUploadStore } from '@/lib/upload-store';

export interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: PlateEditor;
  onOpenDocumentSettings?: () => void;
}

export type ExportFormat = 'pdf' | 'docx' | 'markdown' | 'html' | 'underleaf';

const FORMATS = [
  { value: 'pdf', label: 'PDF', description: 'Print or save a PDF that matches the page.', action: 'Print or save PDF' },
  { value: 'docx', label: 'Word', description: 'An editable Word document.', action: 'Export Word' },
  { value: 'markdown', label: 'Markdown', description: 'Portable plain text.', action: 'Download Markdown' },
  { value: 'html', label: 'HTML', description: 'Structured markup for the web.', action: 'Download HTML' },
  { value: 'underleaf', label: 'Backup', description: 'A complete, lossless .underleaf copy of this document, with images, variables and page settings.', action: 'Download backup' },
] as const satisfies readonly { value: ExportFormat; label: string; description: string; action: string }[];

const PAPER_LABELS: Record<string, string> = { a4: 'A4', 'us-letter': 'US Letter', legal: 'Legal', a3: 'A3', a5: 'A5', b5: 'B5' };
const MARGIN_LABELS: Record<string, string> = { compact: 'Narrow margins', normal: 'Normal margins', wide: 'Wide margins' };

class DocxQuotaError extends Error {
  constructor() {
    super('Your weekly DOCX export limit has been reached, or DOCX export requires an account.');
  }
}

/** Pick a format, see what it will contain, export. Page look and the cover page are set on the document, not here. */
export function ExportDialog({ open, onOpenChange, editor, onOpenDocumentSettings }: ExportDialogProps) {
  const [format, setFormat] = React.useState<ExportFormat>('pdf');
  React.useEffect(() => {
    if (open) setFormat('pdf');
  }, [open]);

  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const id = useDocumentStore((s) => s.id);
  const createdAt = useDocumentStore((s) => s.createdAt);
  const publishing = useDocumentStore((s) => s.publishing);
  const variables = useDocumentStore((s) => s.variables);
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads));
  const value = () => stripTransientEditorNodes(editor.children) as Value;

  const [printHtml, setPrintHtml] = React.useState<string | null>(null);
  const [previewState, setPreviewState] = React.useState<'compiling' | 'ready' | 'error'>('compiling');
  const [retryNonce, setRetryNonce] = React.useState(0);
  const [source, setSource] = React.useState<{ state: 'loading' | 'ready' | 'error'; text: string }>({ state: 'loading', text: '' });
  const [copied, setCopied] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [docxOrientation, setDocxOrientation] = React.useState<'portrait' | 'landscape'>('portrait');

  // Debounced print view for the PDF thumbnail.
  React.useEffect(() => {
    if (!open || format !== 'pdf') return;
    let cancelled = false;
    const controller = new AbortController();
    setPreviewState('compiling');
    const timer = window.setTimeout(() => {
      buildPrintView(value(), { title, publishing, variables }, controller.signal)
        .then((view) => {
          if (cancelled) return;
          setPrintHtml(view.html);
          setPreviewState('ready');
        })
        .catch((err: unknown) => {
          if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
          setPrintHtml(null);
          setPreviewState('error');
        });
    }, 350);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, format, retryNonce, title, publishing, variables, editor, isUploadingImages]);

  // Markdown and HTML are shown before they are downloaded.
  React.useEffect(() => {
    if (!open || (format !== 'markdown' && format !== 'html')) return;
    let cancelled = false;
    setSource({ state: 'loading', text: '' });
    setCopied(false);
    const convert = format === 'markdown'
      ? async () => underleafMarkdown.exportDocument(value(), { frontMatter: publishing.frontMatter, variables })
      : () => plateToHtml(value(), { variables });
    convert()
      .then((text) => { if (!cancelled) setSource({ state: 'ready', text }); })
      .catch(() => { if (!cancelled) setSource({ state: 'error', text: '' }); });
    return () => {
      cancelled = true;
    };
  }, [open, format, editor, variables, publishing.frontMatter]);

  const download = async (run: () => Promise<{ blob: Blob; filename: string }>, success: string, failure: string, track: () => void) => {
    setBusy(true);
    try {
      const job = await run();
      downloadBlob(job.blob, job.filename);
      track();
      toast.success(success);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof DocxQuotaError ? error.message : failure);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (format === 'pdf') {
      try {
        // The browser's print dialog saves the same PDF the CLI renders.
        await printDocument(value(), { title, publishing, variables });
        Analytics.exportPdf();
        onOpenChange(false);
      } catch {
        toast.error('Failed to open the print dialog. Please try again.');
      }
      return;
    }
    if (format === 'docx') {
      return download(
        async () => {
          const quota = await checkDocxExport();
          if (!quota.allowed) throw new DocxQuotaError();
          return createExportJob({ format: 'docx', title, value: value(), publishing, variables, docxOrientation });
        },
        'Downloaded Word document', 'Failed to export Word document', Analytics.exportDocx,
      );
    }
    if (format === 'markdown') {
      return download(() => createExportJob({ format: 'markdown', title, markdownText: source.text }),
        'Downloaded Markdown file', 'Failed to export Markdown. Please try again.', Analytics.exportMarkdown);
    }
    if (format === 'html') {
      return download(() => createExportJob({ format: 'html', title, htmlText: source.text, value: value(), publishing }),
        'Downloaded HTML file', 'Failed to export HTML. Please try again.', Analytics.exportHtml);
    }
    return download(
      () => createExportJob({ format: 'underleaf', title, value: value(), id: id || undefined, createdAt: createdAt || undefined, variables, publishing }),
      'Downloaded Underleaf document', 'Failed to export document backup. Please try again.', () => trackEvent('export_underleaf'),
    );
  };

  const copySource = async () => {
    if (!(await copyText(source.text))) {
      toast.error('Failed to copy to clipboard');
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const selected = FORMATS.find((candidate) => candidate.value === format) ?? FORMATS[0];
  const isSource = format === 'markdown' || format === 'html';
  const exportDisabled = busy
    || (format === 'pdf' && (previewState !== 'ready' || !printHtml || isUploadingImages))
    || (isSource && source.state !== 'ready');
  const pageSummary = [
    PAPER_LABELS[publishing.paperSize || 'a4'] ?? publishing.paperSize,
    MARGIN_LABELS[publishing.margin || 'normal'] ?? 'Normal margins',
    resolveFontFamily(publishing.fontFamily) || DEFAULT_FONT_FAMILY,
    publishing.pageNumbers === false ? 'No page numbers' : 'Page numbers',
  ].join(' · ');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="shrink-0 px-5 pt-5 pb-3 pr-12">
          <DialogTitle>Export</DialogTitle>
          <DialogDescription className="truncate">{title}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-5">
          <Segmented label="Format" value={format} options={FORMATS} onChange={setFormat} />
          <p className="text-xs text-muted-foreground">{selected.description}</p>

          {/* As tall as the Markdown/HTML source, so the dialog keeps its size when the format changes. */}
          <div className="min-h-56">
            {format === 'pdf' && (
              <div className="flex items-start gap-4">
                <div className="relative h-36 w-[6.5rem] shrink-0 overflow-hidden rounded-md border bg-background shadow-xs">
                  {printHtml && <PrintFrame html={printHtml} zoom={0.13} />}
                  {previewState === 'compiling' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-background/60"><SpinnerGapIcon className="size-4 animate-spin text-muted-foreground" /></div>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-1 text-xs">
                  <p className="text-muted-foreground">{pageSummary}</p>
                  {onOpenDocumentSettings && (
                    <Button
                      variant="link"
                      size="xs"
                      className="h-auto self-start px-0 text-xs"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenDocumentSettings();
                      }}
                    >
                      Page settings…
                    </Button>
                  )}
                  {previewState === 'error' && (
                    <div role="alert" className="mt-1 flex items-center gap-2 text-destructive">
                      <span>Preview could not render.</span>
                      <Button variant="ghost" size="xs" className="text-destructive" onClick={() => setRetryNonce((n) => n + 1)}>Try again</Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {format === 'docx' && (
              <Segmented
                label="Page orientation"
                value={docxOrientation}
                options={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]}
                onChange={setDocxOrientation}
              />
            )}

            {isSource && (
              <div className="flex flex-col gap-2">
                <textarea
                  readOnly
                  aria-label={`${selected.label} output`}
                  value={source.text}
                  className="h-56 resize-none rounded-md border bg-muted/30 p-3 font-mono text-xs leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                />
                {source.state === 'error' && <p role="alert" className="text-xs text-destructive">Could not generate {selected.label}.</p>}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="m-0 shrink-0 flex-row items-center justify-end gap-2 rounded-none border-t bg-background px-5 py-3">
          {isSource && (
            <Button variant="ghost" size="sm" className="mr-auto" disabled={source.state !== 'ready'} onClick={() => void copySource()}>
              {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button size="sm" onClick={() => void handleExport()} disabled={exportDisabled}>
            {busy || (format === 'pdf' && previewState === 'compiling')
              ? <SpinnerGapIcon className="animate-spin" data-icon="inline-start" />
              : <DownloadSimpleIcon data-icon="inline-start" />}
            {selected.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

'use client';

import * as React from 'react';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import { DownloadSimpleIcon, SpinnerGapIcon } from '@phosphor-icons/react';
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
import { renderPdf, savePdf } from '@/editor/export/print/print-document';
import type { RenderedPdf } from '@/lib/desktop-app';
import { createExportJob } from '@/editor/export/export-job';
import { useDocumentStore } from '@/editor/document/store';
import { downloadBlob } from '@/lib/file-download';
import { exportLocalDocument } from '@/features/local/local-home-client';
import { Analytics, trackEvent } from '@/lib/analytics';
import { hasUploadingImages, useUploadStore } from '@/lib/upload-store';
import { isBrowserEditor } from '@/lib/product-mode';
import { printInBrowser } from '@/features/browser-editor/browser-print';
import { sheetGeometry } from '@/features/page-view/sheet-css';
import type { UnderleafDocument } from '@/editor/document/schema';

export interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: PlateEditor;
}

/** The engine's own message (the desktop app's commands reject with a plain string), shortened for a dialog. */
function errorDetail(err: unknown): string {
  const text = typeof err === 'string' ? err : err instanceof Error ? err.message : '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 240 ? `${clean.slice(0, 237)}…` : clean;
}

export type ExportFormat = 'pdf' | 'underleaf';

const FORMATS = [
  { value: 'pdf', label: 'PDF', description: '', action: 'Download PDF' },
  { value: 'underleaf', label: 'Underleaf file', description: 'Everything in this document, images included. Open it again with Import.', action: 'Download file' },
] as const satisfies readonly { value: ExportFormat; label: string; description: string; action: string }[];

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** Pick a format and download. Page look and the cover page are set on the document, not here. */
export function ExportDialog({ open, onOpenChange, editor }: ExportDialogProps) {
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
  // On the website the browser's own print window makes the PDF (browser-print.ts), so there is no preview.
  const inBrowser = isBrowserEditor();

  // The PDF is printed as soon as the dialog opens: its first page is the thumbnail, and Download only saves it.
  const [rendered, setRendered] = React.useState<RenderedPdf | null>(null);
  const [previewState, setPreviewState] = React.useState<'compiling' | 'ready' | 'error'>('compiling');
  const [previewError, setPreviewError] = React.useState('');
  const [retryNonce, setRetryNonce] = React.useState(0);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open || format !== 'pdf' || inBrowser) return;
    let cancelled = false;
    const controller = new AbortController();
    setPreviewState('compiling');
    const timer = window.setTimeout(() => {
      renderPdf(value(), { title, publishing, variables }, controller.signal)
        .then((next) => {
          if (cancelled) return;
          setRendered(next);
          setPreviewState('ready');
        })
        .catch((err: unknown) => {
          if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
          setRendered(null);
          setPreviewError(errorDetail(err));
          setPreviewState('error');
        });
    }, 150);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, format, retryNonce, title, publishing, variables, editor, isUploadingImages]);

  const download = async (run: () => Promise<{ blob: Blob; filename: string }>, success: string, failure: string, track: () => void) => {
    setBusy(true);
    try {
      const job = await run();
      downloadBlob(job.blob, job.filename);
      track();
      toast.success(success);
      onOpenChange(false);
    } catch (err) {
      const detail = errorDetail(err);
      toast.error(detail ? `${failure} ${detail}` : failure);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (format === 'pdf' && inBrowser) {
      setBusy(true);
      try {
        const now = new Date().toISOString();
        const document: UnderleafDocument = {
          version: 2, schemaRevision: 2, id: id || crypto.randomUUID(), title, variables, publishing,
          content: value() as unknown as UnderleafDocument['content'], createdAt: createdAt || now, updatedAt: now,
        };
        onOpenChange(false);
        await printInBrowser(document, sheetGeometry(publishing).widthPx);
        Analytics.exportPdf();
      } catch (err) {
        const detail = errorDetail(err);
        toast.error(detail ? `Could not print the PDF: ${detail}` : 'Could not print the PDF. Please try again.');
      } finally {
        setBusy(false);
      }
      return;
    }
    if (format === 'pdf') {
      setBusy(true);
      try {
        if (rendered && await savePdf(rendered.token)) {
          Analytics.exportPdf();
          onOpenChange(false);
        }
      } catch (err) {
        const detail = errorDetail(err);
        toast.error(detail ? `Could not download the PDF: ${detail}` : 'Could not download the PDF. Please try again.');
      } finally {
        setBusy(false);
      }
      return;
    }
    const session = /^\/live\/([^/]+)/.exec(window.location.pathname)?.[1];
    if (session) {
      // The engine packs the saved file and its images into one .uleaf.
      if (await exportLocalDocument({ session })) trackEvent('export_uleaf');
      onOpenChange(false);
      return;
    }
    return download(
      () => createExportJob({ format: 'underleaf', title, value: value(), id: id || undefined, createdAt: createdAt || undefined, variables, publishing }),
      'Downloaded Underleaf document', 'Failed to export the document. Please try again.', () => trackEvent('export_underleaf'),
    );
  };

  const selected = FORMATS.find((candidate) => candidate.value === format) ?? FORMATS[0];
  const exportDisabled = busy
    || (format === 'pdf' && (isUploadingImages || (!inBrowser && (previewState === 'compiling' || previewState === 'error'))));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="shrink-0 px-5 pt-5 pb-3 pr-12">
          <DialogTitle>Download</DialogTitle>
          <DialogDescription className="truncate">{title}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-5">
          <Segmented label="Format" value={format} options={FORMATS} onChange={setFormat} />
          {selected.description && <p className="text-xs text-muted-foreground">{selected.description}</p>}

          {format === 'pdf' && inBrowser && (
            <p className="text-xs text-muted-foreground">Your browser's print window opens with the pages as you see them. Choose Save as PDF there.</p>
          )}
          {format === 'pdf' && !inBrowser && (
            <div className="flex items-start gap-4">
              <div className="relative h-36 w-[6.5rem] shrink-0 overflow-hidden rounded-md border bg-background shadow-xs">
                {rendered && <img src={rendered.preview} alt="First page" className="block size-full object-cover object-top" />}
                {previewState === 'compiling' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-background/60"><SpinnerGapIcon className="size-4 animate-spin text-muted-foreground" /></div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
                {rendered && (
                  <p className="text-muted-foreground">{rendered.pageCount} {rendered.pageCount === 1 ? 'page' : 'pages'}, about {formatSize(rendered.byteLength)}</p>
                )}
                {previewState === 'error' && (
                  <div role="alert" className="mt-1 flex items-center gap-2 text-destructive">
                    <span className="min-w-0 break-words">Preview could not render{previewError ? `: ${previewError}` : '.'}</span>
                    <Button variant="ghost" size="xs" className="text-destructive" onClick={() => setRetryNonce((n) => n + 1)}>Try again</Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="m-0 shrink-0 flex-row items-center justify-end gap-2 rounded-none border-t bg-background px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button size="sm" onClick={() => void handleExport()} disabled={exportDisabled}>
            {busy || (format === 'pdf' && !inBrowser && previewState === 'compiling')
              ? <SpinnerGapIcon className="animate-spin" data-icon="inline-start" />
              : <DownloadSimpleIcon data-icon="inline-start" />}
            {selected.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

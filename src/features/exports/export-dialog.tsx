import * as React from 'react';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import { toast } from 'sonner';
import { stripTransientEditorNodes } from '@/editor/document/document-persistence-utils';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ExportNotes, PdfPages } from './export-preview';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { forgetPdf, renderPdf, savePdf } from '@/editor/export/print/print-document';
import type { RenderedPdf } from '@/lib/desktop-app';
import { createExportJob, type ExportJobFormat } from '@/editor/export/export-job';
import { useDocumentStore } from '@/editor/document/store';
import { servedMarker } from '@/lib/served-app';
import { saveDownload } from '@/lib/file-download';
import { exportLocalDocument } from '@/features/local/local-home-client';
import { Analytics, trackEvent } from '@/lib/analytics';
import { hasUploadingImages, useUploadStore } from '@/lib/upload-store';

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

export type ExportFormat = 'pdf' | ExportJobFormat;

const FORMATS = [
  { value: 'pdf', label: 'PDF', action: 'Export PDF…' },
  { value: 'docx', label: 'Word (.docx)', action: 'Export Word File' },
  { value: 'markdown', label: 'Markdown', action: 'Export Markdown' },
  { value: 'html', label: 'HTML', action: 'Export HTML' },
  { value: 'text', label: 'Plain text', action: 'Export Text' },
  { value: 'underleaf', label: 'Underleaf file', action: 'Export File…' },
] as const satisfies readonly { value: ExportFormat; label: string; action: string }[];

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

  // The PDF is printed as soon as the dialog opens: the preview is its pages, and Export only saves it.
  const [rendered, setRendered] = React.useState<RenderedPdf | null>(null);
  const [previewState, setPreviewState] = React.useState<'compiling' | 'ready' | 'error'>('compiling');
  const [previewError, setPreviewError] = React.useState('');
  const [retryNonce, setRetryNonce] = React.useState(0);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open || format !== 'pdf') return;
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
  // Uploads finishing change what the document prints.
  }, [open, format, retryNonce, title, publishing, variables, editor, isUploadingImages]);

  // The app keeps a PDF's pages open while they can be looked at here; the last one goes with the dialog.
  const token = rendered?.token;
  React.useEffect(() => () => { if (token) forgetPdf(token); }, [token]);

  const download = async (run: () => Promise<{ blob: Blob; filename: string }>, success: string, failure: string, track: () => void) => {
    setBusy(true);
    try {
      const job = await run();
      if (!await saveDownload(job.blob, job.filename)) return;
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
    if (format === 'underleaf' && session && !servedMarker()) {
      // The engine packs the saved file and its images into one .uleaf.
      try {
        if (await exportLocalDocument({ session })) trackEvent('export_uleaf');
        onOpenChange(false);
      } catch (error) {
        toast.error(errorDetail(error) || 'Could not download the file.');
      }
      return;
    }
    return download(
      () => createExportJob({ format, title, value: value(), id: id || undefined, createdAt: createdAt || undefined, variables, publishing }),
      `Exported ${selected.label}`, 'Could not export the document.',
      () => trackEvent(`export_${format}`),
    );
  };

  const selected = FORMATS.find((candidate) => candidate.value === format) ?? FORMATS[0];
  const needsImages = format !== 'text';
  const exportDisabled = busy
    || (needsImages && isUploadingImages)
    || (format === 'pdf' && previewState !== 'ready');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(42rem,calc(100dvh-1rem))] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 px-5 pt-5 pb-3 pr-12">
          <DialogTitle>Export</DialogTitle>
          <DialogDescription className="truncate">{title}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 pb-5 sm:flex-row">
          <fieldset className="grid shrink-0 grid-cols-2 content-start gap-2 sm:w-44 sm:grid-cols-1" disabled={busy} aria-label="Format" aria-describedby={format === 'pdf' ? undefined : 'export-notes'}>
            {FORMATS.map((option) => (
              <label key={option.value} className="flex min-h-9 items-center gap-2 rounded-md border border-line-strong px-3 text-ui hover:bg-fill-hover has-checked:border-brand has-checked:bg-fill-selected">
                <input
                  type="radio"
                  name="export-format"
                  className="size-3.5 shrink-0 accent-brand"
                  value={option.value}
                  checked={format === option.value}
                  onChange={() => setFormat(option.value)}
                />
                {option.label}
              </label>
            ))}
          </fieldset>

          <section aria-label="Preview" className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl bg-desk">
            {format !== 'pdf' ? <ExportNotes id="export-notes" format={format} /> : previewState === 'error' ? (
              <div role="alert" className="m-auto flex max-w-sm flex-col items-center gap-2 p-6 text-center text-ui text-destructive">
                <span className="min-w-0 break-words">Preview could not render{previewError ? `: ${previewError}` : '.'}</span>
                <Button variant="outline" size="sm" onClick={() => setRetryNonce((n) => n + 1)}>Try Again</Button>
              </div>
            ) : <PdfPages rendered={rendered} loading={previewState === 'compiling'} />}
          </section>
        </div>

        <DialogFooter className="m-0 shrink-0 flex-row items-center justify-end gap-2 rounded-none border-t bg-background px-5 py-3">
          {needsImages && isUploadingImages && <p role="status" className="mr-auto text-xs text-muted-foreground">Waiting for images to finish uploading…</p>}
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="brand" size="sm" onClick={() => void handleExport()} disabled={exportDisabled}>
            {(busy || (format === 'pdf' && previewState === 'compiling')) && <Spinner size="sm" aria-hidden />}
            {selected.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

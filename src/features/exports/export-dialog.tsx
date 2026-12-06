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
import { pdfSizes, previewFirstPage, savePdf } from '@/editor/export/print/print-document';
import { createExportJob } from '@/editor/export/export-job';
import { useDocumentStore } from '@/editor/document/store';
import { downloadBlob } from '@/lib/file-download';
import { downloadFrom, exportUrl } from '@/features/local/local-home-client';
import { Analytics, trackEvent } from '@/lib/analytics';
import { Slider } from '@/components/ui/slider';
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

export type ExportFormat = 'pdf' | 'underleaf';

const FORMATS = [
  { value: 'pdf', label: 'PDF', description: '', action: 'Download PDF' },
  { value: 'underleaf', label: 'Underleaf file', description: 'Everything in this document, images included. Open it again with Import.', action: 'Download file' },
] as const satisfies readonly { value: ExportFormat; label: string; description: string; action: string }[];

/** From the lightest compression to the strongest; the slider's four stops. */
const COMPRESSION_LABELS = ['Original quality', 'High quality', 'Balanced', 'Smallest'] as const;

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** Pick a format, shrink the PDF if you like, download. Page look and the cover page are set on the document, not here. */
export function ExportDialog({ open, onOpenChange, editor }: ExportDialogProps) {
  const [format, setFormat] = React.useState<ExportFormat>('pdf');
  const [compression, setCompression] = React.useState(0);
  React.useEffect(() => {
    if (open) { setFormat('pdf'); setCompression(0); }
  }, [open]);

  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const id = useDocumentStore((s) => s.id);
  const createdAt = useDocumentStore((s) => s.createdAt);
  const publishing = useDocumentStore((s) => s.publishing);
  const variables = useDocumentStore((s) => s.variables);
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads));
  const value = () => stripTransientEditorNodes(editor.children) as Value;

  // The first page as Typst prints it.
  const [preview, setPreview] = React.useState<string | null>(null);
  const [previewState, setPreviewState] = React.useState<'compiling' | 'ready' | 'error'>('compiling');
  React.useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const [previewError, setPreviewError] = React.useState('');
  const [retryNonce, setRetryNonce] = React.useState(0);
  const [busy, setBusy] = React.useState(false);

  // Debounced thumbnail.
  React.useEffect(() => {
    if (!open || format !== 'pdf') return;
    let cancelled = false;
    const controller = new AbortController();
    setPreviewState('compiling');
    const timer = window.setTimeout(() => {
      previewFirstPage(value(), { title, publishing, variables }, controller.signal)
        .then(({ url }) => {
          if (cancelled) { URL.revokeObjectURL(url); return; }
          setPreview(url);
          setPreviewState('ready');
        })
        .catch((err: unknown) => {
          if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
          setPreview(null);
          setPreviewError(errorDetail(err));
          setPreviewState('error');
        });
    }, 350);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, format, retryNonce, title, publishing, variables, editor, isUploadingImages]);

  // What the PDF weighs at each setting (the desktop app measures them; a browser cannot).
  const [sizes, setSizes] = React.useState<number[] | null>(null);
  React.useEffect(() => {
    if (!open || format !== 'pdf') return;
    let cancelled = false;
    const controller = new AbortController();
    setSizes(null);
    const timer = window.setTimeout(() => {
      pdfSizes(value(), { title, publishing, variables }, controller.signal)
        .then((next) => { if (!cancelled) setSizes(next); })
        .catch(() => { if (!cancelled) setSizes(null); });
    }, 600);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, format, retryNonce, title, publishing, variables, editor, isUploadingImages]);
  // Without images every setting gives the same file, so there is nothing to choose.
  const canCompress = !!sizes && sizes.length === COMPRESSION_LABELS.length && sizes[sizes.length - 1] < sizes[0] * 0.95;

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
    if (format === 'pdf') {
      setBusy(true);
      try {
        // The same PDF the CLI renders: the desktop app saves it with a Save panel, a browser downloads it.
        if (await savePdf(value(), { title, publishing, variables, compression: canCompress ? compression : 0 })) {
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
      downloadFrom(exportUrl({ session }));
      trackEvent('export_uleaf');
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
    || (format === 'pdf' && (previewState === 'compiling' || previewState === 'error' || isUploadingImages));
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

          {format === 'pdf' && (
            <div className="flex items-start gap-4">
              <div className="relative h-36 w-[6.5rem] shrink-0 overflow-hidden rounded-md border bg-background shadow-xs">
                {preview && <img src={preview} alt="First page" className="block size-full object-cover object-top" />}
                {previewState === 'compiling' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-background/60"><SpinnerGapIcon className="size-4 animate-spin text-muted-foreground" /></div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
                {canCompress ? (
                  <>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{COMPRESSION_LABELS[compression]}</span>
                      <span className="text-muted-foreground">about {formatSize(sizes[compression])}</span>
                    </div>
                    <Slider
                      aria-label="Compression"
                      showValue={false}
                      min={0}
                      max={COMPRESSION_LABELS.length - 1}
                      step={1}
                      value={compression}
                      onValueChange={(next) => setCompression(Array.isArray(next) ? next[0] : next)}
                    />
                    <div className="flex justify-between text-2xs text-muted-foreground"><span>Best quality</span><span>Smaller file</span></div>
                  </>
                ) : sizes ? (
                  <p className="text-muted-foreground">About {formatSize(sizes[0])}</p>
                ) : null}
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

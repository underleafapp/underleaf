'use client';

import * as React from 'react';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import {
  ArrowCounterClockwiseIcon,
  CaretDownIcon,
  CaretRightIcon,
  CheckIcon,
  CopyIcon,
  DownloadSimpleIcon,
  FileCodeIcon,
  FileDocIcon,
  FileHtmlIcon,
  FilePdfIcon,
  FileTextIcon,
  PlusIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { InputBorderless } from '@/components/ui/input-borderless';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { fontStyle } from '@/components/font-family-picker';
import { VariantPicker } from '@/components/variant-picker';
import { buildDocumentArtifact, compilePlateToPdf } from '@/editor/export/typst/compile';
import { plateToMarkdown } from '@/editor/export/markdown';
import { plateToHtml } from '@/editor/export/html';
import { createExportJob } from '@/editor/export/export-job';
import { useDocumentStore } from '@/editor/document/store';
import { downloadBlob } from '@/lib/file-download';
import { checkDocxExport } from '@/lib/payments';
import { CompileError } from '@/lib/compile-errors';
import { Analytics, trackEvent } from '@/lib/analytics';
import { copyText } from '@/lib/clipboard';
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from '@/lib/fonts';
import { cn } from '@/lib/utils';
import { PdfViewer } from '@/components/pdf-viewer';
import { hasUploadingImages, useUploadStore } from '@/lib/upload-store';
import { AdditionalFormatOption, FormatOption } from '@/features/exports/export-format-options';

type CoverLine = { label: string; value: string };
type CoverPageForm = {
  enabled: boolean;
  title: string;
  author: string;
  subject: string;
  date: string;
  college: string;
  registrationNumber: string;
  lines: CoverLine[];
  variant: 'centered' | 'minimal' | 'academic';
  fontFamily?: string;
};

function readCoverPage(value: unknown): CoverPageForm {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const string = (key: string) => typeof source[key] === 'string' ? source[key] as string : '';
  const variant: CoverPageForm['variant'] = source.variant === 'minimal' || source.variant === 'academic' ? source.variant : 'centered';
  const lines = Array.isArray(source.lines) ? source.lines.flatMap((line): CoverLine[] => {
    if (line === null || typeof line !== 'object' || Array.isArray(line)) return [];
    const entry = line as Record<string, unknown>;
    return [{ label: typeof entry.label === 'string' ? entry.label : '', value: typeof entry.value === 'string' ? entry.value : '' }];
  }) : [];
  return {
    enabled: source.enabled === true,
    title: string('title'),
    author: string('author'),
    subject: string('subject'),
    date: string('date'),
    college: string('college'),
    registrationNumber: string('registrationNumber'),
    lines,
    variant,
    fontFamily: typeof source.fontFamily === 'string' ? source.fontFamily : undefined,
  };
}

export interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: PlateEditor;
  onOpenDocumentSettings?: () => void;
}

export type ExportFormat = 'pdf' | 'docx' | 'markdown' | 'html' | 'typst' | 'underleaf';

export const EXPORT_FORMATS = {
  primary: ['pdf', 'docx'] as const,
  additional: ['markdown', 'html', 'typst', 'underleaf'] as const,
} satisfies { primary: readonly ExportFormat[]; additional: readonly ExportFormat[] };

export function ExportDialog({ open, onOpenChange, editor, onOpenDocumentSettings }: ExportDialogProps) {
  const [format, setFormat] = React.useState<ExportFormat>('pdf');
  const [moreFormatsOpen, setMoreFormatsOpen] = React.useState(false);
  const [previewExpanded, setPreviewExpanded] = React.useState(false);
  const [coverSettingsOpen, setCoverSettingsOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setFormat('pdf');
    setPreviewExpanded(false);
    setCoverSettingsOpen(false);
  }, [open]);

  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const id = useDocumentStore((s) => s.id);
  const createdAt = useDocumentStore((s) => s.createdAt);
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const variables = useDocumentStore((s) => s.variables);
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads));

  // PDF Preview State
  const [pdfBytes, setPdfBytes] = React.useState<Uint8Array | null>(null);
  const [pdfUrl, setPdfUrl] = React.useState<string | null>(null);
  const [pageCount, setPageCount] = React.useState(1);
  const [previewState, setPreviewState] = React.useState<'idle' | 'compiling' | 'ready' | 'error'>('idle');
  const [errorText, setErrorText] = React.useState<string | null>(null);
  const [retryNonce, setRetryNonce] = React.useState(0);

  // Text Formats State
  const [typstText, setTypstText] = React.useState('');
  const [markdownText, setMarkdownText] = React.useState('');
  const [htmlText, setHtmlText] = React.useState('');
  const [sourceState, setSourceState] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [copiedFormat, setCopiedFormat] = React.useState<string | null>(null);
  const [isExportingDocx, setIsExportingDocx] = React.useState(false);
  const [docxOrientation, setDocxOrientation] = React.useState<'portrait' | 'landscape'>('portrait');

  // Debounced PDF Compilation
  React.useEffect(() => {
    if (!open || format !== 'pdf') return;

    let cancelled = false;
    const controller = new AbortController();
    setPreviewState('compiling');
    setErrorText(null);
    setPdfBytes(null);
    setPdfUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });

    const timer = window.setTimeout(() => {
      const editorValue = editor.children as Value;
      compilePlateToPdf(
        editorValue,
        {
          title,
          publishing,
          variables,
        },
        controller.signal
      )
        .then((result) => {
          if (cancelled) return;
          setPdfBytes(result.pdf);
          const blob = new Blob([new Uint8Array(result.pdf)], { type: 'application/pdf' });
          const nextUrl = URL.createObjectURL(blob);
          setPdfUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
          setPreviewState('ready');
        })
        .catch((err: unknown) => {
          if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
          setPdfBytes(null);
          setErrorText(err instanceof CompileError && (err.kind === 'typst' || err.kind === 'validation')
            ? 'Check the document content and try again.'
            : 'The PDF could not be generated. Please try again.');
          setPreviewState('error');
        });
    }, 350);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, format, retryNonce, title, publishing, variables, editor, isUploadingImages]);

  // Clean up PDF blob URL
  React.useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  // Generate text formats when their tabs open
  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let cancelled = false;
    if (format !== 'typst' && format !== 'markdown' && format !== 'html') return;
    setSourceState('loading');
    if (format === 'typst') {
      setTypstText('');
      void buildDocumentArtifact(editor.children as Value, {
          title,
          publishing,
          variables,
        }, controller.signal)
        .then((artifact) => {
          if (!cancelled) {
            setTypstText(artifact.source);
            setSourceState('ready');
          }
        })
        .catch(() => {
          if (!cancelled) setSourceState('error');
        });
    } else if (format === 'markdown') {
      setMarkdownText('');
      try {
        const md = plateToMarkdown(editor.children as Value, { variables });
        setMarkdownText(md);
        setSourceState('ready');
      } catch {
        setSourceState('error');
      }
    } else if (format === 'html') {
      setHtmlText('');
      void (async () => {
        try {
          const html = await plateToHtml(editor.children as Value, { variables });
          if (!cancelled) {
            setHtmlText(html);
            setSourceState('ready');
          }
        } catch {
          if (!cancelled) setSourceState('error');
        }
      })();
    }
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, format, editor, title, publishing, variables]);

  const cover = readCoverPage(publishing.coverPage);
  const coverEnabled = cover.enabled === true;

  const updateCover = (patch: Partial<CoverPageForm>) => {
    setPublishing((prev) => ({
      ...prev,
      coverPage: { ...prev.coverPage, ...readCoverPage(prev.coverPage), ...patch },
    }));
  };

  const updateCoverLines = (change: (lines: CoverLine[]) => CoverLine[]) => {
    setPublishing((prev) => {
      const current = readCoverPage(prev.coverPage);
      return { ...prev, coverPage: { ...prev.coverPage, ...current, lines: change(current.lines) } };
    });
  };

  const updateCoverLine = (index: number, field: 'label' | 'value', value: string) => {
    updateCoverLines((current) => current.map((line, position) => position === index ? { ...line, [field]: value } : line));
  };

  const addCoverLine = () => {
    updateCoverLines((current) => [...current, { label: '', value: '' }]);
  };

  const removeCoverLine = (index: number) => {
    updateCoverLines((current) => current.filter((_, position) => position !== index));
  };

  // Export actions
  const handleDownloadPdf = async () => {
    if (!pdfBytes) return;
    try {
      const job = await createExportJob({ format: 'pdf', title, pdfBytes });
      downloadBlob(job.blob, job.filename);
      Analytics.exportPdf();
      toast.success('Downloaded PDF');
      onOpenChange(false);
    } catch (error) {
      toast.error('Failed to export PDF. Please try again.');
    }
  };

  const handleDownloadDocx = async () => {
    setIsExportingDocx(true);
    try {
      const quota = await checkDocxExport();
      if (!quota.allowed) {
        toast.error('Your weekly DOCX export limit has been reached, or DOCX export requires an account.');
        return;
      }
      const job = await createExportJob({ format: 'docx', title, value: editor.children as Value, publishing, variables, docxOrientation });
      downloadBlob(job.blob, job.filename);
      Analytics.exportDocx();
      toast.success('Downloaded Word document');
      onOpenChange(false);
    } catch (e) {
      toast.error('Failed to export Word document');
    } finally {
      setIsExportingDocx(false);
    }
  };

  const handleDownloadTypst = async () => {
    try {
      const job = await createExportJob({ format: 'typst', title, typstText });
      downloadBlob(job.blob, job.filename);
      trackEvent('export_typst');
      toast.success('Downloaded Typst source file');
      onOpenChange(false);
    } catch (error) {
      toast.error('Failed to export Typst. Please try again.');
    }
  };

  const handleDownloadMarkdown = async () => {
    try {
      const job = await createExportJob({ format: 'markdown', title, markdownText });
      downloadBlob(job.blob, job.filename);
      Analytics.exportMarkdown();
      toast.success('Downloaded Markdown file');
      onOpenChange(false);
    } catch (error) {
      toast.error('Failed to export Markdown. Please try again.');
    }
  };

  const handleDownloadHtml = async () => {
    try {
      const job = await createExportJob({ format: 'html', title, htmlText, value: editor.children as Value, publishing });
      downloadBlob(job.blob, job.filename);
      Analytics.exportHtml();
      toast.success('Downloaded HTML file');
      onOpenChange(false);
    } catch (error) {
      toast.error('Failed to export HTML. Please try again.');
    }
  };

  const handleDownloadUnderleaf = async () => {
    try {
      const job = await createExportJob({ format: 'underleaf', title, value: editor.children as Value, id: id || undefined, createdAt: createdAt || undefined, variables, publishing });
      downloadBlob(job.blob, job.filename);
      trackEvent('export_underleaf');
      toast.success('Downloaded Underleaf document');
      onOpenChange(false);
    } catch (error) {
      toast.error('Failed to export document backup. Please try again.');
    }
  };

  const copyToClipboard = async (text: string, format: string) => {
    const ok = await copyText(text);
    if (!ok) {
      toast.error('Failed to copy to clipboard');
      return;
    }

    setCopiedFormat(format);
    setTimeout(() => setCopiedFormat(null), 2000);
    toast.success(`Copied ${format} to clipboard`);
  };

  const handleExport = () => {
    if (format === 'pdf') void handleDownloadPdf();
    if (format === 'docx') void handleDownloadDocx();
    if (format === 'typst') void handleDownloadTypst();
    if (format === 'markdown') void handleDownloadMarkdown();
    if (format === 'html') void handleDownloadHtml();
    if (format === 'underleaf') void handleDownloadUnderleaf();
  };

  const exportLabel = {
    pdf: 'Export PDF',
    docx: 'Export Word',
    typst: 'Download Typst',
    markdown: 'Download Markdown',
    html: 'Download HTML',
    underleaf: 'Download backup',
  }[format];

  const exportDisabled = (format === 'pdf' && (previewState !== 'ready' || !pdfBytes || isUploadingImages))
    || ((format === 'typst' || format === 'markdown' || format === 'html') && sourceState !== 'ready')
    || isExportingDocx;

  const setSelectedFormat = (nextFormat: ExportFormat) => {
    setFormat(nextFormat);
    if (nextFormat === 'typst' || nextFormat === 'markdown' || nextFormat === 'html') setSourceState('loading');
    setPreviewExpanded(false);
    setCoverSettingsOpen(false);
    setMoreFormatsOpen(false);
  };

  const paperLabel = {
    a4: 'A4',
    'us-letter': 'US Letter',
    legal: 'Legal',
    a3: 'A3',
    a5: 'A5',
    b5: 'B5',
  }[publishing.paperSize || 'a4'] || publishing.paperSize || 'A4';
  const marginLabel = {
    compact: 'Compact margins',
    normal: 'Normal margins',
    wide: 'Wide margins',
  }[publishing.margin || 'normal'] || 'Normal margins';
  const fontLabel = resolveFontFamily(publishing.fontFamily) || DEFAULT_FONT_FAMILY;
  const pageNumbersLabel = publishing.pageNumbers === false ? 'No page numbers' : 'Page numbers';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(
        'flex max-h-[calc(100dvh-1rem)] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:rounded-2xl',
        previewExpanded ? 'h-[calc(100dvh-1rem)] sm:h-[min(88vh,860px)] sm:max-w-5xl lg:max-w-6xl' : 'w-full sm:max-w-xl'
      )}>
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-14 sm:px-6 sm:py-5">
          <DialogTitle className="text-base font-semibold tracking-tight sm:text-lg">Export</DialogTitle>
          <DialogDescription className="flex min-w-0 items-center gap-1.5 text-xs">
            <span className="truncate text-foreground/80">{title}</span>
            <span aria-hidden="true" className="text-muted-foreground/50">·</span>
            <span className="shrink-0">Choose what you want to make.</span>
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-5 px-5 py-5 sm:px-6 sm:py-6">
            <section aria-labelledby="export-format-heading" className="flex flex-col gap-2">
              <h3 id="export-format-heading" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Format</h3>
              <div className="flex flex-col gap-2">
                <FormatOption
                  format="pdf"
                  selected={format === 'pdf'}
                  onSelect={() => setSelectedFormat('pdf')}
                  icon={<FilePdfIcon className="size-5" />}
                  title="PDF"
                  description="Best for sharing"
                />
                <FormatOption
                  format="docx"
                  selected={format === 'docx'}
                  onSelect={() => setSelectedFormat('docx')}
                  icon={<FileDocIcon className="size-5" />}
                  title="Word"
                  description="Editable document"
                />
                <Popover open={moreFormatsOpen} onOpenChange={setMoreFormatsOpen}>
                  <PopoverTrigger render={<Button variant="outline" className="h-11 justify-between rounded-xl px-3 text-left text-xs font-normal" />}>
                    <span className="flex items-center gap-3"><FileCodeIcon className="size-5 text-muted-foreground" /><span>More formats…</span></span>
                    <CaretRightIcon className="size-4 text-muted-foreground" />
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] p-1.5">
                    <p className="px-2.5 py-2 text-xs font-medium text-muted-foreground">Additional formats</p>
                    <div className="flex flex-col">
                      <AdditionalFormatOption format="markdown" selected={format === 'markdown'} onSelect={() => setSelectedFormat('markdown')} icon={<FileTextIcon />} title="Markdown" description="Portable plain text" />
                      <AdditionalFormatOption format="html" selected={format === 'html'} onSelect={() => setSelectedFormat('html')} icon={<FileHtmlIcon />} title="HTML" description="Structured web markup" />
                      <AdditionalFormatOption format="typst" selected={format === 'typst'} onSelect={() => setSelectedFormat('typst')} icon={<FileCodeIcon />} title="Typst" description="Native source code" />
                      <AdditionalFormatOption format="underleaf" selected={format === 'underleaf'} onSelect={() => setSelectedFormat('underleaf')} icon={<FileCodeIcon />} title="Underleaf document backup" description="Complete lossless copy" />
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
              {format !== 'pdf' && format !== 'docx' && (
                <p className="mt-1 text-xs text-muted-foreground">Selected: <span className="font-medium text-foreground">{format === 'underleaf' ? 'Underleaf document backup' : format.toUpperCase()}</span></p>
              )}
            </section>

          {format === 'pdf' && (
            <div className={cn(
              'flex flex-col gap-4',
              previewExpanded && 'md:grid md:grid-cols-[minmax(320px,0.8fr)_minmax(380px,1.2fr)] md:gap-0'
            )}>
              <div className={cn('flex flex-col gap-4', previewExpanded && 'border-b p-5 md:min-h-0 md:overflow-y-auto md:border-r md:border-b-0 sm:p-6')}>
                {!previewExpanded && (
                  <>
                    <div className="rounded-xl border bg-muted/25 px-3.5 py-3">
                      <p className="text-xs font-medium">Using saved document settings</p>
                      <p className="mt-1 text-xs text-muted-foreground">{paperLabel} · {marginLabel} · {fontLabel} · {pageNumbersLabel}</p>
                      <Button
                        variant="link"
                        size="xs"
                        className="mt-2 h-auto px-0 text-xs"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenDocumentSettings?.();
                        }}
                        disabled={!onOpenDocumentSettings}
                      >
                        Document Settings…
                      </Button>
                    </div>

                    <div className="overflow-hidden rounded-xl border bg-muted/30 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-medium">PDF preview</p>
                          <p className="text-[11px] text-muted-foreground">{pageCount} {pageCount === 1 ? 'page' : 'pages'}</p>
                        </div>
                        <Button variant="outline" size="xs" onClick={() => setPreviewExpanded(true)}>
                          Preview <CaretRightIcon data-icon="inline-end" />
                        </Button>
                      </div>
                      <div className="relative mx-auto h-36 max-w-[11rem] overflow-hidden rounded-md border bg-background shadow-sm">
                        {pdfUrl ? (
                          <PdfViewer key={pdfUrl} pdfUrl={pdfUrl} scale={0.45} enablePinchToResize={false} renderTextLayer={false} renderAnnotationLayer={false} onPageCountChange={(count) => setPageCount(Math.max(1, count))} />
                        ) : (
                          <div className="flex h-full items-center justify-center text-muted-foreground"><SpinnerGapIcon className="size-4 animate-spin" /></div>
                        )}
                        {previewState === 'compiling' && <div className="absolute inset-0 flex items-center justify-center bg-background/60"><SpinnerGapIcon className="size-4 animate-spin text-muted-foreground" /></div>}
                      </div>
                      {previewState === 'error' && (
                        <div role="alert" className="mt-2 flex items-center justify-between gap-2 text-[11px] text-destructive">
                          <span>Preview could not render.</span>
                          <Button variant="ghost" size="xs" className="text-destructive" onClick={() => setRetryNonce((n) => n + 1)}>Try again</Button>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {previewExpanded && (
                  <section className="flex flex-col gap-3">
                    <div>
                      <h3 className="text-sm font-medium">PDF options</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">One-off settings for this PDF.</p>
                    </div>
                    <button
                      type="button"
                      aria-expanded={coverSettingsOpen}
                      onClick={() => setCoverSettingsOpen((open) => !open)}
                      className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs font-medium hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      <span className="flex items-center gap-2">{coverSettingsOpen ? <CaretDownIcon /> : <CaretRightIcon />} Cover page</span>
                      <span className="text-[11px] font-normal text-muted-foreground">{coverEnabled ? 'Included' : 'Not included'}</span>
                    </button>
                  </section>
                )}

                {previewExpanded && coverSettingsOpen && (
                <section className="border-t pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <div>
                        <Label htmlFor="export-cover-enabled" className="text-sm font-medium">Include cover page</Label>
                        <p className="text-xs text-muted-foreground">Add a designed first page to this PDF.</p>
                      </div>
                    </div>
                    <Switch
                      id="export-cover-enabled"
                      checked={coverEnabled}
                      onCheckedChange={(enabled) => updateCover({ enabled })}
                    />
                  </div>

                  {coverEnabled && (
                    <div className="mt-5 flex flex-col gap-4">
                      <div>
                        <Label className="mb-2 block text-xs">Layout</Label>
                        <VariantPicker<CoverPageForm['variant']>
                          value={cover.variant || 'centered'}
                          onChange={(variant) => updateCover({ variant })}
                          options={[
                            { value: 'centered', label: 'Centered', preview: <div className="flex h-full flex-col items-center justify-center text-center"><div className="text-[10px] font-bold">Title</div><div className="text-[8px] text-muted-foreground">Author</div></div> },
                            { value: 'minimal', label: 'Minimal', preview: <div className="flex h-full w-full flex-col items-start justify-center"><div className="text-[10px] font-bold">Title</div><div className="my-0.5 w-full border-t" /><div className="text-[8px] text-muted-foreground">Author</div></div> },
                            { value: 'academic', label: 'Academic', preview: <div className="flex h-full w-full flex-col items-center justify-center"><div className="text-[8px] text-muted-foreground">College</div><div className="my-0.5 w-3/4 border-t" /><div className="text-[10px] font-bold">Title</div></div> },
                          ]}
                        />
                      </div>

                      <div className="flex flex-col gap-2.5">
                        <InputBorderless
                          value={cover.title}
                          onChange={(e) => updateCover({ title: e.target.value })}
                          placeholder="Cover Title (or leave blank to use document title)"
                          style={fontStyle(cover.fontFamily)}
                        />
                        <InputBorderless
                          value={cover.author}
                          onChange={(e) => updateCover({ author: e.target.value })}
                          placeholder="Author Name"
                          style={fontStyle(cover.fontFamily)}
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <InputBorderless
                            value={cover.subject}
                            onChange={(e) => updateCover({ subject: e.target.value })}
                            placeholder="Subject"
                            style={fontStyle(cover.fontFamily)}
                          />
                          <InputBorderless
                            value={cover.date}
                            onChange={(e) => updateCover({ date: e.target.value })}
                            placeholder="Date"
                            style={fontStyle(cover.fontFamily)}
                          />
                          <InputBorderless
                            value={cover.college}
                            onChange={(e) => updateCover({ college: e.target.value })}
                            placeholder="University / Organization"
                            style={fontStyle(cover.fontFamily)}
                          />
                          <InputBorderless
                            value={cover.registrationNumber}
                            onChange={(e) => updateCover({ registrationNumber: e.target.value })}
                            placeholder="Reg / ID Number"
                            style={fontStyle(cover.fontFamily)}
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        <div className="mb-2 flex items-center justify-between">
                          <Label className="text-xs">Additional details</Label>
                          <Button variant="ghost" size="xs" onClick={addCoverLine}>
                            <PlusIcon data-icon="inline-start" /> Add line
                          </Button>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {cover.lines.map((line, index) => (
                            <div key={index} className="grid grid-cols-1 sm:grid-cols-[0.8fr_1.2fr_auto] items-center gap-1.5">
                              <InputBorderless
                                value={line.label}
                                onChange={(e) => updateCoverLine(index, 'label', e.target.value)}
                                placeholder="Label"
                              />
                              <InputBorderless
                                value={line.value}
                                onChange={(e) => updateCoverLine(index, 'value', e.target.value)}
                                placeholder="Value"
                              />
                              <Button variant="ghost" size="icon-xs" aria-label={`Remove detail ${index + 1}`} onClick={() => removeCoverLine(index)}>
                                <XIcon />
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </section>
                )}
              </div>

              {previewExpanded && <aside className="flex min-h-[420px] flex-col bg-muted/35 p-4 md:min-h-0 md:overflow-y-auto sm:p-5">
                <div className="sticky top-0 mb-3 flex items-center justify-between rounded-xl border bg-background/90 px-3 py-2 shadow-xs backdrop-blur">
                  <div>
                    <p className="text-xs font-medium">Preview</p>
                    <p className="text-[11px] text-muted-foreground">
                      {pageCount} {pageCount === 1 ? 'page' : 'pages'} · {publishing.paperSize?.toUpperCase() || 'A4'}
                    </p>
                  </div>
                  <Button variant="ghost" size="xs" onClick={() => setRetryNonce((n) => n + 1)}>
                    <ArrowCounterClockwiseIcon data-icon="inline-start" />
                    Refresh
                  </Button>
                </div>

                <div className="relative flex min-h-[340px] flex-1 flex-col items-center justify-center">
                  {previewState === 'error' ? (
                    <div className="flex flex-col items-center gap-2 p-6 text-center text-destructive">
                      <WarningCircleIcon className="size-8" />
                      <p className="text-sm font-medium text-foreground">Preview could not render</p>
                      {errorText && <p className="max-w-xs break-words font-mono text-[11px] text-muted-foreground line-clamp-6">{errorText}</p>}
                      <Button variant="outline" size="sm" onClick={() => setRetryNonce((n) => n + 1)}>Try again</Button>
                    </div>
                  ) : pdfUrl ? (
                    <div className="h-full min-h-[340px] w-full max-w-[360px]">
                      <PdfViewer
                        key={pdfUrl}
                        pdfUrl={pdfUrl}
                        scale={0.85}
                        enablePinchToResize={false}
                        renderTextLayer={false}
                        renderAnnotationLayer={false}
                        onPageCountChange={(count) => setPageCount(Math.max(1, count))}
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                        <SpinnerGapIcon className="size-5 animate-spin" />
                        <span className="text-xs">Building preview…</span>
                    </div>
                  )}

                  {previewState === 'compiling' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-background/60 backdrop-blur-xs">
                      <div className="flex items-center gap-2 rounded-full border bg-background px-3.5 py-1.5 text-xs text-muted-foreground shadow-sm">
                        <SpinnerGapIcon className="size-3.5 animate-spin" />
                        Updating…
                      </div>
                    </div>
                  )}
                </div>
              </aside>}
            </div>
          )}

          {format === 'docx' && (
          <div className="min-h-0 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-5 py-8 sm:px-8 sm:py-12">
              <div className="flex items-start gap-4">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"><FileDocIcon className="size-5" /></div>
                <div>
                  <h3 className="text-sm font-medium">Editable Word document</h3>
                  <p className="mt-1 max-w-lg text-xs leading-relaxed text-muted-foreground">
                    Best for collaboration and further editing. Headings, lists, tables, callouts, and rich text remain editable.
                  </p>
                </div>
              </div>

              <section className="flex flex-col gap-3 border-t pt-6">
                  <Label className="text-xs font-medium">Page orientation</Label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      aria-pressed={docxOrientation === 'portrait'}
                      onClick={() => setDocxOrientation('portrait')}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border p-3 text-left text-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                        docxOrientation === 'portrait' ? 'border-foreground/25 bg-muted font-medium' : 'border-border text-muted-foreground'
                      )}
                    >
                      <span className="h-8 w-6 rounded-sm border bg-background shadow-xs" />
                      <span><span className="block text-foreground">Portrait</span><span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">Standard pages</span></span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={docxOrientation === 'landscape'}
                      onClick={() => setDocxOrientation('landscape')}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border p-3 text-left text-xs transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                        docxOrientation === 'landscape' ? 'border-foreground/25 bg-muted font-medium' : 'border-border text-muted-foreground'
                      )}
                    >
                      <span className="h-6 w-8 rounded-sm border bg-background shadow-xs" />
                      <span><span className="block text-foreground">Landscape</span><span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">Wide layouts</span></span>
                    </button>
                  </div>
              </section>
            </div>
          </div>
          )}

          {format === 'typst' && (
          <div className="flex min-h-0 flex-col gap-3 p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Typst Source</p>
                  <p className="text-xs text-muted-foreground">Native Typst source code for local compilation and CLI workflows.</p>
                </div>
                <Button variant="outline" size="xs" disabled={sourceState !== 'ready'} onClick={() => copyToClipboard(typstText, 'Typst')}>
                  {copiedFormat === 'Typst' ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
                  {copiedFormat === 'Typst' ? 'Copied' : 'Copy'}
                </Button>
              </div>

              <textarea
                readOnly
                aria-label="Typst source output"
                value={typstText}
                className="min-h-0 flex-1 resize-none rounded-xl border bg-muted/30 p-4 font-mono text-xs leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
              />
              {sourceState === 'error' && <p role="alert" className="text-xs text-destructive">Could not generate Typst source.</p>}
          </div>
          )}

          {format === 'markdown' && (
          <div className="flex min-h-0 flex-col gap-3 p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Markdown</p>
                  <p className="text-xs text-muted-foreground">Portable plain text for technical workflows.</p>
                </div>
                <Button variant="outline" size="xs" disabled={sourceState !== 'ready'} onClick={() => copyToClipboard(markdownText, 'Markdown')}>
                  {copiedFormat === 'Markdown' ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
                  {copiedFormat === 'Markdown' ? 'Copied' : 'Copy'}
                </Button>
              </div>

              <textarea
                readOnly
                aria-label="Markdown output"
                value={markdownText}
                className="min-h-0 flex-1 resize-none rounded-xl border bg-muted/30 p-4 font-mono text-xs leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
              />
              {sourceState === 'error' && <p role="alert" className="text-xs text-destructive">Could not generate Markdown.</p>}
          </div>
          )}

          {format === 'html' && (
          <div className="flex min-h-0 flex-col gap-3 p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">HTML</p>
                  <p className="text-xs text-muted-foreground">Structured markup ready for the web.</p>
                </div>
                <Button variant="outline" size="xs" disabled={sourceState !== 'ready'} onClick={() => copyToClipboard(htmlText, 'HTML')}>
                  {copiedFormat === 'HTML' ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
                  {copiedFormat === 'HTML' ? 'Copied' : 'Copy'}
                </Button>
              </div>

              <textarea
                readOnly
                aria-label="HTML output"
                value={htmlText}
                className="min-h-0 flex-1 resize-none rounded-xl border bg-muted/30 p-4 font-mono text-xs leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
              />
              {sourceState === 'error' && <p role="alert" className="text-xs text-destructive">Could not generate HTML.</p>}
          </div>
          )}

          {format === 'underleaf' && (
          <div className="min-h-0 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-5 py-8 sm:px-8 sm:py-12">
              <div className="flex items-start gap-4">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"><FileCodeIcon className="size-5" /></div>
                <div>
                  <h3 className="text-sm font-medium">Underleaf source file</h3>
                  <p className="mt-1 max-w-lg text-xs leading-relaxed text-muted-foreground">
                    A complete, lossless copy of this document. Use it for backups or to continue editing in Underleaf on another device.
                  </p>
                </div>
              </div>
              <div className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
                {['Content and formatting', 'Images and variables', 'Publishing settings'].map((item) => (
                  <div key={item} className="flex items-center gap-2 bg-background px-4 py-3 text-xs">
                    <CheckIcon className="size-3.5 text-muted-foreground" />
                    {item}
                  </div>
                ))}
              </div>
            </div>
          </div>
          )}
          </div>
        </div>

        <DialogFooter className="m-0 shrink-0 flex-row items-center justify-between rounded-none border-t bg-background px-4 py-3 sm:px-6">
          <p className="hidden text-xs text-muted-foreground sm:block">Exports are created locally on this device.</p>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button size="sm" onClick={handleExport} disabled={exportDisabled}>
              {isExportingDocx || (format === 'pdf' && previewState === 'compiling' && !pdfBytes)
                ? <SpinnerGapIcon className="animate-spin" data-icon="inline-start" />
                : <DownloadSimpleIcon data-icon="inline-start" />}
              {exportLabel}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

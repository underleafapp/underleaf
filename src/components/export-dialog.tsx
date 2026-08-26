'use client';

import * as React from 'react';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import { Document, Page, pdfjs } from 'react-pdf';
import {
  ArrowCounterClockwiseIcon,
  BookOpenIcon,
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
import { InputBorderless } from '@/components/ui/input-borderless';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FontFamilyPicker, fontStyle } from '@/components/font-family-picker';
import { VariantPicker } from '@/components/variant-picker';
import { compilePlateToPdf } from '@/editor/export/typst/compile';
import { plateToDocxBlob } from '@/editor/export/docx';
import { plateToMarkdown } from '@/editor/export/markdown';
import { plateToHtml } from '@/editor/export/html';
import { useDocumentStore } from '@/editor/document/store';
import type { UnderleafDocument } from '@/editor/document/schema';
import { downloadBlob } from '@/lib/storage-adapter';
import { CompileError } from '@/lib/typst';
import { Analytics, trackEvent } from '@/lib/analytics';
import { cn } from '@/lib/utils';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: PlateEditor;
}

type TabKey = 'pdf' | 'docx' | 'markdown' | 'html' | 'underleaf';

export function ExportDialog({ open, onOpenChange, editor }: ExportDialogProps) {
  const [tab, setTab] = React.useState<TabKey>('pdf');
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const id = useDocumentStore((s) => s.id);
  const publishing = useDocumentStore((s) => s.publishing);
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const variables = useDocumentStore((s) => s.variables);

  // PDF Preview State
  const [pdfBytes, setPdfBytes] = React.useState<Uint8Array | null>(null);
  const [pdfUrl, setPdfUrl] = React.useState<string | null>(null);
  const [pageCount, setPageCount] = React.useState(1);
  const [previewState, setPreviewState] = React.useState<'idle' | 'compiling' | 'ready' | 'error'>('idle');
  const [errorText, setErrorText] = React.useState<string | null>(null);
  const [retryNonce, setRetryNonce] = React.useState(0);

  // Text Formats State
  const [markdownText, setMarkdownText] = React.useState('');
  const [htmlText, setHtmlText] = React.useState('');
  const [copiedFormat, setCopiedFormat] = React.useState<string | null>(null);
  const [isExportingDocx, setIsExportingDocx] = React.useState(false);
  const [docxOrientation, setDocxOrientation] = React.useState<'portrait' | 'landscape'>('portrait');

  // Debounced PDF Compilation
  React.useEffect(() => {
    if (!open || tab !== 'pdf') return;

    let cancelled = false;
    const controller = new AbortController();
    setPreviewState('compiling');
    setErrorText(null);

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
          const blob = new Blob([result.pdf as unknown as BlobPart], { type: 'application/pdf' });
          const nextUrl = URL.createObjectURL(blob);
          setPdfUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
          setPreviewState('ready');
        })
        .catch((err: unknown) => {
          if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
          const msg =
            err instanceof CompileError
              ? err.details || err.message
              : err instanceof Error
                ? err.message
                : String(err);
          setErrorText(msg);
          setPreviewState('error');
        });
    }, 350);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, tab, retryNonce, title, publishing, variables, editor]);

  // Clean up PDF blob URL
  React.useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  // Generate Markdown and HTML when their tabs open
  React.useEffect(() => {
    if (!open) return;
    if (tab === 'markdown') {
      try {
        const md = plateToMarkdown(editor.children as Value);
        setMarkdownText(md);
      } catch {
        setMarkdownText('Failed to generate markdown');
      }
    } else if (tab === 'html') {
      void (async () => {
        try {
          const html = await plateToHtml(editor.children as Value);
          setHtmlText(html);
        } catch {
          setHtmlText('Failed to generate HTML');
        }
      })();
    }
  }, [open, tab, editor]);

  const cover = (publishing.coverPage as Record<string, any>) || {
    enabled: false,
    title: '',
    author: '',
    subject: '',
    date: '',
    college: '',
    registrationNumber: '',
    lines: [],
  };
  const coverEnabled = cover.enabled === true;

  const updateCover = (patch: Record<string, any>) => {
    setPublishing((prev) => ({
      ...prev,
      coverPage: { ...cover, ...patch },
    }));
  };

  const updateCoverLine = (index: number, field: 'label' | 'value', value: string) => {
    const lines = Array.isArray(cover.lines) ? [...cover.lines] : [];
    lines[index] = { ...lines[index], [field]: value };
    updateCover({ lines });
  };

  const addCoverLine = () => {
    const lines = Array.isArray(cover.lines) ? [...cover.lines] : [];
    lines.push({ label: '', value: '' });
    updateCover({ lines });
  };

  const removeCoverLine = (index: number) => {
    const lines = Array.isArray(cover.lines) ? [...cover.lines] : [];
    lines.splice(index, 1);
    updateCover({ lines });
  };

  // Export actions
  const handleDownloadPdf = () => {
    if (!pdfBytes) return;
    const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
    const filename = `${title.replace(/\s+/g, '_') || 'document'}.pdf`;
    downloadBlob(blob, filename);
    Analytics.exportPdf();
    toast.success('Downloaded PDF');
    onOpenChange(false);
  };

  const handleDownloadDocx = async () => {
    setIsExportingDocx(true);
    try {
      const blob = await plateToDocxBlob(editor.children as Value, {
        title,
        orientation: docxOrientation,
        fontFamily: publishing.fontFamily,
      });
      const filename = `${title.replace(/\s+/g, '_') || 'document'}.docx`;
      downloadBlob(blob, filename);
      Analytics.exportDocx();
      toast.success('Downloaded Word document');
      onOpenChange(false);
    } catch (e) {
      toast.error('Failed to export Word document');
    } finally {
      setIsExportingDocx(false);
    }
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([markdownText], { type: 'text/markdown' });
    const filename = `${title.replace(/\s+/g, '_') || 'document'}.md`;
    downloadBlob(blob, filename);
    Analytics.exportMarkdown();
    toast.success('Downloaded Markdown file');
    onOpenChange(false);
  };

  const handleDownloadHtml = () => {
    const blob = new Blob([htmlText], { type: 'text/html' });
    const filename = `${title.replace(/\s+/g, '_') || 'document'}.html`;
    downloadBlob(blob, filename);
    Analytics.exportHtml();
    toast.success('Downloaded HTML file');
    onOpenChange(false);
  };

  const handleDownloadUnderleaf = () => {
    const doc: UnderleafDocument = {
      version: 2,
      id: id || crypto.randomUUID(),
      title,
      content: editor.children as any,
      variables,
      publishing,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
    const filename = `${title.replace(/\s+/g, '_') || 'document'}.underleaf`;
    downloadBlob(blob, filename);
    trackEvent('export_underleaf');
    toast.success('Downloaded Underleaf document');
    onOpenChange(false);
  };

  const copyToClipboard = async (text: string, format: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFormat(format);
      setTimeout(() => setCopiedFormat(null), 2000);
      toast.success(`Copied ${format} to clipboard`);
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-hidden sm:max-w-5xl lg:max-w-6xl flex flex-col p-0 gap-0">
        <DialogHeader className="border-b px-6 py-4">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-lg font-bold">Export Document</DialogTitle>
              <DialogDescription className="text-xs">
                Export “{title}” to high-quality PDF, Word, Markdown, HTML, or Underleaf JSON.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="flex-1 flex flex-col min-h-0">
          <div className="border-b px-6 bg-muted/20">
            <TabsList className="bg-transparent h-10 gap-2 p-0">
              <TabsTrigger value="pdf" className="gap-1.5 text-xs data-active:border-b-2 data-active:border-primary rounded-none">
                <FilePdfIcon className="size-4 text-red-500" />
                PDF
              </TabsTrigger>
              <TabsTrigger value="docx" className="gap-1.5 text-xs data-active:border-b-2 data-active:border-primary rounded-none">
                <FileDocIcon className="size-4 text-blue-500" />
                Word (.docx)
              </TabsTrigger>
              <TabsTrigger value="markdown" className="gap-1.5 text-xs data-active:border-b-2 data-active:border-primary rounded-none">
                <FileTextIcon className="size-4 text-emerald-500" />
                Markdown
              </TabsTrigger>
              <TabsTrigger value="html" className="gap-1.5 text-xs data-active:border-b-2 data-active:border-primary rounded-none">
                <FileHtmlIcon className="size-4 text-orange-500" />
                HTML
              </TabsTrigger>
              <TabsTrigger value="underleaf" className="gap-1.5 text-xs data-active:border-b-2 data-active:border-primary rounded-none">
                <FileCodeIcon className="size-4 text-purple-500" />
                Underleaf (.underleaf)
              </TabsTrigger>
            </TabsList>
          </div>

          {/* TAB: PDF */}
          <TabsContent value="pdf" className="flex-1 m-0 min-h-0">
            <div className="grid min-h-0 h-[60vh] grid-cols-1 md:grid-cols-[minmax(340px,0.85fr)_minmax(360px,1.15fr)]">
              {/* Settings Panel */}
              <div className="min-h-0 overflow-y-auto border-b p-5 md:border-b-0 md:border-r space-y-5">
                {/* Page Setup */}
                <section className="rounded-xl border border-border/60 p-4 space-y-3.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Document Layout</span>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs">Paper Size</Label>
                      <select
                        value={publishing.paperSize || 'a4'}
                        onChange={(e) => setPublishing((p) => ({ ...p, paperSize: e.target.value }))}
                        className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none"
                      >
                        <option value="a4">A4 (210 × 297 mm)</option>
                        <option value="us-letter">US Letter (8.5 × 11 in)</option>
                        <option value="legal">Legal (8.5 × 14 in)</option>
                        <option value="a3">A3</option>
                        <option value="a5">A5</option>
                        <option value="b5">B5</option>
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs">Margins</Label>
                      <select
                        value={publishing.margin || 'normal'}
                        onChange={(e) => setPublishing((p) => ({ ...p, margin: e.target.value as any }))}
                        className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none"
                      >
                        <option value="compact">Compact (1.5 cm)</option>
                        <option value="normal">Normal (2.5 cm)</option>
                        <option value="wide">Wide (3.5 cm)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <Label className="text-xs mb-1 block">Typography Font</Label>
                    <FontFamilyPicker
                      value={publishing.fontFamily}
                      onChange={(fontFamily) => setPublishing((p) => ({ ...p, fontFamily }))}
                      className="w-full h-8 text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <Label htmlFor="pdf-page-numbers" className="text-xs font-medium">Page Numbers</Label>
                    <Switch
                      id="pdf-page-numbers"
                      checked={publishing.pageNumbers !== false}
                      onCheckedChange={(checked) => setPublishing((p) => ({ ...p, pageNumbers: checked }))}
                    />
                  </div>
                </section>

                {/* Cover Page */}
                <section className="rounded-xl border border-border/60 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <BookOpenIcon className="size-4 text-primary" />
                      <div>
                        <Label htmlFor="export-cover-enabled" className="text-xs font-semibold">Cover Page</Label>
                        <p className="text-[11px] text-muted-foreground">Prepend a title page to the PDF.</p>
                      </div>
                    </div>
                    <Switch
                      id="export-cover-enabled"
                      checked={coverEnabled}
                      onCheckedChange={(enabled) => updateCover({ enabled })}
                    />
                  </div>

                  {coverEnabled && (
                    <div className="mt-4 space-y-3.5 border-t pt-3.5">
                      <div>
                        <Label className="mb-2 block text-xs text-muted-foreground">Style</Label>
                        <VariantPicker
                          value={cover.variant || 'centered'}
                          onChange={(variant) => updateCover({ variant })}
                          options={[
                            { value: 'centered', label: 'Centered', preview: <div className="flex h-full flex-col items-center justify-center text-center"><div className="text-[10px] font-bold">Title</div><div className="text-[8px] text-muted-foreground">Author</div></div> },
                            { value: 'minimal', label: 'Minimal', preview: <div className="flex h-full w-full flex-col items-start justify-center"><div className="text-[10px] font-bold">Title</div><div className="my-0.5 w-full border-t" /><div className="text-[8px] text-muted-foreground">Author</div></div> },
                            { value: 'academic', label: 'Academic', preview: <div className="flex h-full w-full flex-col items-center justify-center"><div className="text-[8px] text-muted-foreground">College</div><div className="my-0.5 w-3/4 border-t" /><div className="text-[10px] font-bold">Title</div></div> },
                          ]}
                        />
                      </div>

                      <div className="space-y-2.5">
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
                        <div className="grid grid-cols-2 gap-2">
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

                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <Label className="text-xs text-muted-foreground">Custom Metadata Lines</Label>
                          <Button variant="ghost" size="xs" onClick={addCoverLine}>
                            <PlusIcon /> Add
                          </Button>
                        </div>
                        <div className="space-y-1.5">
                          {(cover.lines ?? []).map((line: any, index: number) => (
                            <div key={index} className="grid grid-cols-[0.8fr_1.2fr_auto] items-center gap-1.5">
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
                              <Button variant="ghost" size="icon-xs" onClick={() => removeCoverLine(index)}>
                                <XIcon />
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              </div>

              {/* PDF Live Preview */}
              <aside className="min-h-0 overflow-y-auto bg-muted/25 p-5 flex flex-col">
                <div className="sticky top-0 z-10 mb-3 flex items-center justify-between rounded-lg border bg-background/90 px-3 py-2 backdrop-blur shadow-xs">
                  <div>
                    <p className="text-xs font-semibold">Typst PDF Preview</p>
                    <p className="text-[11px] text-muted-foreground">
                      {publishing.paperSize?.toUpperCase() || 'A4'} · {publishing.margin || 'normal'} margins
                    </p>
                  </div>
                  <Button variant="ghost" size="xs" onClick={() => setRetryNonce((n) => n + 1)} className="gap-1">
                    <ArrowCounterClockwiseIcon className="size-3" />
                    Refresh
                  </Button>
                </div>

                <div className="relative flex-1 flex flex-col items-center justify-center min-h-[340px]">
                  {previewState === 'error' ? (
                    <div className="flex flex-col items-center gap-2 p-6 text-center text-destructive">
                      <WarningCircleIcon className="size-8" />
                      <p className="text-xs font-medium">Compilation issue</p>
                      {errorText && <p className="max-w-xs text-[11px] text-muted-foreground">{errorText}</p>}
                    </div>
                  ) : pdfUrl ? (
                    <Document
                      file={pdfUrl}
                      key={pdfUrl}
                      loading={null}
                      onLoadSuccess={({ numPages }) => setPageCount(Math.max(1, numPages))}
                      className="flex flex-col items-center gap-4 py-2"
                    >
                      {Array.from({ length: pageCount }, (_, index) => (
                        <Page
                          key={index + 1}
                          pageNumber={index + 1}
                          width={280}
                          renderTextLayer={false}
                          renderAnnotationLayer={false}
                          className="overflow-hidden rounded-md border border-border/60 bg-white shadow-md"
                        />
                      ))}
                    </Document>
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <SpinnerGapIcon className="size-6 animate-spin text-primary" />
                      <span className="text-xs">Rendering PDF preview…</span>
                    </div>
                  )}

                  {previewState === 'compiling' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-background/60 backdrop-blur-xs">
                      <div className="flex items-center gap-2 rounded-full border bg-background px-3.5 py-1.5 text-xs text-foreground shadow-sm">
                        <SpinnerGapIcon className="size-3.5 animate-spin text-primary" />
                        Updating preview…
                      </div>
                    </div>
                  )}
                </div>
              </aside>
            </div>

            <DialogFooter className="border-t px-6 py-3.5 flex items-center justify-between">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleDownloadPdf} disabled={!pdfBytes} className="gap-1.5">
                <DownloadSimpleIcon className="size-4" />
                Download PDF
              </Button>
            </DialogFooter>
          </TabsContent>

          {/* TAB: Word DOCX */}
          <TabsContent value="docx" className="flex-1 m-0 p-6 min-h-0 flex flex-col justify-between">
            <div className="max-w-xl mx-auto space-y-6 w-full py-4">
              <div className="flex items-center gap-3">
                <FileDocIcon className="size-8 text-blue-500 shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Microsoft Word Document (.docx)</h3>
                  <p className="text-xs text-muted-foreground">
                    Export editable headings, lists, tables, callouts, and formatted content to DOCX format.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border/80 p-4 bg-muted/20 space-y-4">
                <div>
                  <Label className="text-xs font-medium">Page Orientation</Label>
                  <div className="mt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setDocxOrientation('portrait')}
                      className={cn(
                        'flex-1 rounded-lg border p-3 text-left text-xs transition-colors',
                        docxOrientation === 'portrait' ? 'border-primary bg-primary/5 font-semibold text-primary' : 'border-border bg-background text-foreground'
                      )}
                    >
                      Portrait (Standard)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDocxOrientation('landscape')}
                      className={cn(
                        'flex-1 rounded-lg border p-3 text-left text-xs transition-colors',
                        docxOrientation === 'landscape' ? 'border-primary bg-primary/5 font-semibold text-primary' : 'border-border bg-background text-foreground'
                      )}
                    >
                      Landscape (Wide)
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter className="border-t pt-4">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button size="sm" onClick={handleDownloadDocx} disabled={isExportingDocx} className="gap-1.5">
                {isExportingDocx ? <SpinnerGapIcon className="size-4 animate-spin" /> : <DownloadSimpleIcon className="size-4" />}
                Download .docx
              </Button>
            </DialogFooter>
          </TabsContent>

          {/* TAB: Markdown */}
          <TabsContent value="markdown" className="flex-1 m-0 p-6 min-h-0 flex flex-col justify-between">
            <div className="flex-1 flex flex-col min-h-0 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileTextIcon className="size-5 text-emerald-500" />
                  <span className="text-xs font-semibold">Markdown Output</span>
                </div>
                <Button variant="outline" size="xs" onClick={() => copyToClipboard(markdownText, 'Markdown')} className="gap-1 text-xs">
                  {copiedFormat === 'Markdown' ? <CheckIcon className="size-3 text-emerald-500" /> : <CopyIcon className="size-3" />}
                  {copiedFormat === 'Markdown' ? 'Copied' : 'Copy'}
                </Button>
              </div>

              <textarea
                readOnly
                value={markdownText}
                className="flex-1 w-full min-h-[220px] rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs text-foreground outline-none resize-none"
              />
            </div>

            <DialogFooter className="border-t pt-4">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button size="sm" onClick={handleDownloadMarkdown} className="gap-1.5">
                <DownloadSimpleIcon className="size-4" />
                Download .md
              </Button>
            </DialogFooter>
          </TabsContent>

          {/* TAB: HTML */}
          <TabsContent value="html" className="flex-1 m-0 p-6 min-h-0 flex flex-col justify-between">
            <div className="flex-1 flex flex-col min-h-0 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileHtmlIcon className="size-5 text-orange-500" />
                  <span className="text-xs font-semibold">HTML Output</span>
                </div>
                <Button variant="outline" size="xs" onClick={() => copyToClipboard(htmlText, 'HTML')} className="gap-1 text-xs">
                  {copiedFormat === 'HTML' ? <CheckIcon className="size-3 text-emerald-500" /> : <CopyIcon className="size-3" />}
                  {copiedFormat === 'HTML' ? 'Copied' : 'Copy'}
                </Button>
              </div>

              <textarea
                readOnly
                value={htmlText}
                className="flex-1 w-full min-h-[220px] rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs text-foreground outline-none resize-none"
              />
            </div>

            <DialogFooter className="border-t pt-4">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button size="sm" onClick={handleDownloadHtml} className="gap-1.5">
                <DownloadSimpleIcon className="size-4" />
                Download .html
              </Button>
            </DialogFooter>
          </TabsContent>

          {/* TAB: Underleaf JSON */}
          <TabsContent value="underleaf" className="flex-1 m-0 p-6 min-h-0 flex flex-col justify-between">
            <div className="max-w-xl mx-auto space-y-4 w-full py-6 text-center">
              <FileCodeIcon className="size-12 text-purple-500 mx-auto" />
              <h3 className="text-sm font-semibold text-foreground">Underleaf Document Format (.underleaf)</h3>
              <p className="text-xs text-muted-foreground">
                Download the complete canonical JSON document package, including all rich text nodes, images, layout settings, and template variables.
              </p>
            </div>

            <DialogFooter className="border-t pt-4">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button size="sm" onClick={handleDownloadUnderleaf} className="gap-1.5">
                <DownloadSimpleIcon className="size-4" />
                Download .underleaf
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

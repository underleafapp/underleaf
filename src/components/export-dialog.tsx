'use client';

import * as React from 'react';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FontFamilyPicker, fontStyle } from '@/components/font-family-picker';
import { VariantPicker } from '@/components/variant-picker';
import { compilePlateToPdf } from '@/editor/export/typst/compile';
import { plateToTypst } from '@/editor/export/typst/serialize-document';
import { plateToDocxBlob } from '@/editor/export/docx';
import { plateToMarkdown } from '@/editor/export/markdown';
import { plateToHtml, wrapHtmlDocument } from '@/editor/export/html';
import { useDocumentStore } from '@/editor/document/store';
import type { UnderleafDocument } from '@/editor/document/schema';
import { downloadBlob } from '@/lib/storage-adapter';
import { CompileError } from '@/lib/typst';
import { Analytics, trackEvent } from '@/lib/analytics';
import { cn } from '@/lib/utils';
import { PdfViewer } from '@/components/pdf-viewer';

export interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: PlateEditor;
}

type TabKey = 'pdf' | 'docx' | 'typst' | 'markdown' | 'html' | 'underleaf';

export function ExportDialog({ open, onOpenChange, editor }: ExportDialogProps) {
  const [tab, setTab] = React.useState<TabKey>('pdf');
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const id = useDocumentStore((s) => s.id);
  const folderId = useDocumentStore((s) => s.folderId);
  const createdAt = useDocumentStore((s) => s.createdAt);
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
  const [typstText, setTypstText] = React.useState('');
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
          setPdfBytes(null);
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

  // Generate text formats when their tabs open
  React.useEffect(() => {
    if (!open) return;
    if (tab === 'typst') {
      try {
        const res = plateToTypst(editor.children as Value, {
          title,
          publishing,
          variables,
        });
        setTypstText(res.source);
      } catch {
        setTypstText('// Failed to generate Typst source');
      }
    } else if (tab === 'markdown') {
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
  }, [open, tab, editor, title, publishing, variables]);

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
        margin: publishing.margin,
        variables,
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

  const handleDownloadTypst = () => {
    const blob = new Blob([typstText], { type: 'text/plain;charset=utf-8' });
    const filename = `${title.replace(/\s+/g, '_') || 'document'}.typ`;
    downloadBlob(blob, filename);
    trackEvent('export_typst');
    toast.success('Downloaded Typst source file');
    onOpenChange(false);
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
    const fullHtml = wrapHtmlDocument(htmlText, {
      title,
      fontFamily: publishing.fontFamily,
    });
    const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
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
      folderId: folderId ?? null,
      variables,
      publishing,
      createdAt: createdAt || new Date().toISOString(),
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

  const handleExport = () => {
    if (tab === 'pdf') handleDownloadPdf();
    if (tab === 'docx') void handleDownloadDocx();
    if (tab === 'typst') handleDownloadTypst();
    if (tab === 'markdown') handleDownloadMarkdown();
    if (tab === 'html') handleDownloadHtml();
    if (tab === 'underleaf') handleDownloadUnderleaf();
  };

  const exportLabel = {
    pdf: previewState === 'compiling' && !pdfBytes ? 'Preparing PDF…' : 'Download PDF',
    docx: isExportingDocx ? 'Preparing Word…' : 'Download Word',
    typst: 'Download .typ',
    markdown: 'Download Markdown',
    html: 'Download HTML',
    underleaf: 'Download .underleaf',
  }[tab];

  const exportDisabled = (tab === 'pdf' && (previewState !== 'ready' || !pdfBytes)) || isExportingDocx;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[calc(100dvh-1rem)] max-h-[860px] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:h-[min(88vh,860px)] sm:max-w-5xl sm:rounded-2xl lg:max-w-6xl">
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-14 sm:px-6 sm:py-5">
          <DialogTitle className="text-base font-semibold tracking-tight sm:text-lg">Export</DialogTitle>
          <DialogDescription className="flex min-w-0 items-center gap-1.5 text-xs">
            <span className="truncate text-foreground/80">{title}</span>
            <span aria-hidden="true" className="text-muted-foreground/50">·</span>
            <span className="shrink-0">Choose a format and review its settings.</span>
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="min-h-0 flex-1 gap-0">
          <div className="shrink-0 overflow-x-auto border-b px-3 sm:px-5">
            <TabsList variant="line" className="h-11 min-w-max gap-1 p-0">
              <TabsTrigger value="pdf" className="h-full flex-none gap-2 px-3 text-xs">
                <FilePdfIcon />
                PDF
              </TabsTrigger>
              <TabsTrigger value="docx" className="h-full flex-none gap-2 px-3 text-xs">
                <FileDocIcon />
                Word
              </TabsTrigger>
              <TabsTrigger value="typst" className="h-full flex-none gap-2 px-3 text-xs">
                <FileCodeIcon />
                Typst (.typ)
              </TabsTrigger>
              <TabsTrigger value="markdown" className="h-full flex-none gap-2 px-3 text-xs">
                <FileTextIcon />
                Markdown
              </TabsTrigger>
              <TabsTrigger value="html" className="h-full flex-none gap-2 px-3 text-xs">
                <FileHtmlIcon />
                HTML
              </TabsTrigger>
              <TabsTrigger value="underleaf" className="h-full flex-none gap-2 px-3 text-xs">
                <FileCodeIcon />
                Underleaf
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="pdf" className="m-0 min-h-0 overflow-y-auto md:overflow-hidden">
            <div className="grid min-h-full grid-cols-1 md:h-full md:grid-cols-[minmax(320px,0.8fr)_minmax(380px,1.2fr)]">
              <div className="flex flex-col gap-5 border-b p-5 md:min-h-0 md:overflow-y-auto md:border-r md:border-b-0 sm:p-6">
                <section className="flex flex-col gap-4">
                  <div>
                    <h3 className="text-sm font-medium">Page setup</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Changes update the preview automatically.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs">Paper size</Label>
                      <Select
                        value={publishing.paperSize || 'a4'}
                        onValueChange={(value) => setPublishing((p) => ({ ...p, paperSize: value ?? 'a4' }))}
                      >
                        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectGroup>
                          <SelectItem value="a4">A4 · 210 × 297 mm</SelectItem>
                          <SelectItem value="us-letter">US Letter · 8.5 × 11 in</SelectItem>
                          <SelectItem value="legal">Legal · 8.5 × 14 in</SelectItem>
                          <SelectItem value="a3">A3</SelectItem>
                          <SelectItem value="a5">A5</SelectItem>
                          <SelectItem value="b5">B5</SelectItem>
                        </SelectGroup></SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs">Margins</Label>
                      <Select
                        value={publishing.margin || 'normal'}
                        onValueChange={(value) => setPublishing((p) => ({ ...p, margin: (value ?? 'normal') as any }))}
                      >
                        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectGroup>
                          <SelectItem value="compact">Compact · 1.5 cm</SelectItem>
                          <SelectItem value="normal">Normal · 2.5 cm</SelectItem>
                          <SelectItem value="wide">Wide · 3.5 cm</SelectItem>
                        </SelectGroup></SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs">Typeface</Label>
                    <FontFamilyPicker
                      value={publishing.fontFamily}
                      onChange={(fontFamily) => setPublishing((p) => ({ ...p, fontFamily }))}
                      className="h-8 w-full text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2.5">
                    <Label htmlFor="pdf-page-numbers" className="text-xs font-medium">Show page numbers</Label>
                    <Switch
                      id="pdf-page-numbers"
                      checked={publishing.pageNumbers !== false}
                      onCheckedChange={(checked) => setPublishing((p) => ({ ...p, pageNumbers: checked }))}
                    />
                  </div>
                </section>

                <section className="border-t pt-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <div className="flex size-8 items-center justify-center rounded-lg bg-muted"><BookOpenIcon className="size-4" /></div>
                      <div>
                        <Label htmlFor="export-cover-enabled" className="text-sm font-medium">Cover page</Label>
                        <p className="text-xs text-muted-foreground">Add a designed first page.</p>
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
                          {(cover.lines ?? []).map((line: any, index: number) => (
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
              </div>

              <aside className="flex min-h-[420px] flex-col bg-muted/35 p-4 md:min-h-0 md:overflow-y-auto sm:p-5">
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
              </aside>
            </div>

          </TabsContent>

          <TabsContent value="docx" className="m-0 min-h-0 overflow-y-auto">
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
          </TabsContent>

          <TabsContent value="typst" className="m-0 flex min-h-0 flex-col gap-3 p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Typst Source</p>
                  <p className="text-xs text-muted-foreground">Native Typst source code for local compilation and CLI workflows.</p>
                </div>
                <Button variant="outline" size="xs" onClick={() => copyToClipboard(typstText, 'Typst')}>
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
          </TabsContent>

          <TabsContent value="markdown" className="m-0 flex min-h-0 flex-col gap-3 p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Markdown</p>
                  <p className="text-xs text-muted-foreground">Portable plain text for technical workflows.</p>
                </div>
                <Button variant="outline" size="xs" onClick={() => copyToClipboard(markdownText, 'Markdown')}>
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
          </TabsContent>

          <TabsContent value="html" className="m-0 flex min-h-0 flex-col gap-3 p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">HTML</p>
                  <p className="text-xs text-muted-foreground">Structured markup ready for the web.</p>
                </div>
                <Button variant="outline" size="xs" onClick={() => copyToClipboard(htmlText, 'HTML')}>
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
          </TabsContent>

          <TabsContent value="underleaf" className="m-0 min-h-0 overflow-y-auto">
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
          </TabsContent>
        </Tabs>

        <DialogFooter className="m-0 shrink-0 flex-row items-center justify-between rounded-none border-t bg-background px-4 py-3 sm:px-6">
          <p className="hidden text-xs text-muted-foreground sm:block">Exports are created locally on this device.</p>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button size="sm" onClick={handleExport} disabled={exportDisabled}>
              {isExportingDocx || (tab === 'pdf' && previewState === 'compiling' && !pdfBytes)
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

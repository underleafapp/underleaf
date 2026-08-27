'use client';

import * as React from 'react';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import { Document, Page, pdfjs } from 'react-pdf';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CodeIcon,
  DownloadSimpleIcon,
  FilePdfIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { compilePlateToPdf } from '@/editor/export/typst/compile';
import { plateToTypst } from '@/editor/export/typst/serialize-document';
import { useDocumentStore } from '@/editor/document/store';
import { downloadBlob } from '@/lib/storage-adapter';
import { CompileError } from '@/lib/typst';
import { cn } from '@/lib/utils';

const previewCache = new Map<string, Uint8Array>();
const PREVIEW_CACHE_LIMIT = 8;

// PDF.js worker setup
pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export interface PdfLivePreviewProps {
  editor: PlateEditor;
  className?: string;
}

export function PdfLivePreview({ editor, className }: PdfLivePreviewProps) {
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const publishing = useDocumentStore((s) => s.publishing);
  const variables = useDocumentStore((s) => s.variables);
  const globalRevision = useDocumentStore((s) => s.globalRevision);

  const [pdfBytes, setPdfBytes] = React.useState<Uint8Array | null>(null);
  const [pdfUrl, setPdfUrl] = React.useState<string | null>(null);
  const [pageCount, setPageCount] = React.useState(1);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [continuous, setContinuous] = React.useState(true);
  const [scale, setScale] = React.useState(0.9);
  const [compiling, setCompiling] = React.useState(false);
  const [errorText, setErrorText] = React.useState<string | null>(null);
  const [showSource, setShowSource] = React.useState(false);
  const [typstSource, setTypstSource] = React.useState('');

  const containerRef = React.useRef<HTMLDivElement>(null);

  // Compile on change (debounced)
  React.useEffect(() => {
    let cancelled = false;
    setCompiling(true);
    setErrorText(null);

    const timer = window.setTimeout(async () => {
      const editorValue = editor.children as Value;

      try {
        const { source } = plateToTypst(editorValue, {
          title,
          publishing,
          variables,
        });
        if (!cancelled) {
          setTypstSource(source);
        }

        const cacheKey = JSON.stringify({ source, title, publishing, variables });
        const cachedPdf = previewCache.get(cacheKey);
        if (cachedPdf) {
          if (cancelled) return;
          setPdfBytes(cachedPdf);
          const cachedUrl = URL.createObjectURL(new Blob([cachedPdf as unknown as BlobPart], { type: 'application/pdf' }));
          setPdfUrl((previous) => {
            if (previous) URL.revokeObjectURL(previous);
            return cachedUrl;
          });
          setCompiling(false);
          return;
        }

        const result = await compilePlateToPdf(editorValue, {
          title,
          publishing,
          variables,
        });

        if (cancelled) return;

        setPdfBytes(result.pdf);
        previewCache.set(cacheKey, result.pdf);
        if (previewCache.size > PREVIEW_CACHE_LIMIT) {
          const oldestKey = previewCache.keys().next().value;
          if (oldestKey) previewCache.delete(oldestKey);
        }
        const blob = new Blob([result.pdf as unknown as BlobPart], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        setPdfUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setCompiling(false);
      } catch (err) {
        if (cancelled) return;
        setCompiling(false);
        if (err instanceof CompileError) {
          setErrorText(err.message);
        } else {
          setErrorText(err instanceof Error ? err.message : 'Compilation failed');
        }
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editor, globalRevision, title, publishing, variables]);

  // Clean up object URL
  React.useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  const handleDownload = () => {
    if (!pdfBytes) {
      toast.error('PDF is compiling, please wait...');
      return;
    }
    const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'document'}.pdf`;
    const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
    downloadBlob(blob, filename);
    toast.success('Downloaded PDF');
  };

  const handleZoomIn = () => setScale((s) => Math.min(2.0, +(s + 0.1).toFixed(1)));
  const handleZoomOut = () => setScale((s) => Math.max(0.4, +(s - 0.1).toFixed(1)));
  const handleResetZoom = () => setScale(0.9);

  return (
    <div className={cn('flex flex-col h-full bg-muted/40 border-l border-border/60 select-none', className)}>
      {/* Top Preview Controls Bar */}
      <div className="flex items-center justify-between px-3 h-10 border-b border-border/60 bg-background/80 backdrop-blur-xs shrink-0 text-xs">
        <div className="flex items-center gap-1.5">
          <FilePdfIcon className="size-4 text-rose-500" />
          <span className="font-medium text-foreground">Typst Live Preview</span>
          {compiling && (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground ml-1">
              <SpinnerGapIcon className="size-3 animate-spin text-primary" />
              <span>Compiling…</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {/* Zoom controls */}
          <div className="flex items-center gap-0.5 bg-muted/60 rounded-md p-0.5 mr-1">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={scale <= 0.4}
              title="Zoom out"
              className="size-6 flex items-center justify-center rounded hover:bg-background text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors"
            >
              <MagnifyingGlassMinusIcon className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetZoom}
              title="Reset zoom (90%)"
              className="px-1.5 h-6 flex items-center justify-center text-[10px] font-mono rounded hover:bg-background text-muted-foreground hover:text-foreground transition-colors"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={scale >= 2.0}
              title="Zoom in"
              className="size-6 flex items-center justify-center rounded hover:bg-background text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors"
            >
              <MagnifyingGlassPlusIcon className="size-3.5" />
            </button>
          </div>

          <Button
            variant={continuous ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setContinuous((value) => !value)}
            title={continuous ? 'Show one page at a time' : 'Show all pages'}
            aria-label={continuous ? 'Switch to single-page preview' : 'Switch to continuous preview'}
          >
            {continuous ? 'Continuous' : 'Single page'}
          </Button>

          {/* Page navigation */}
          {!continuous && pageCount > 1 && (
            <div className="flex items-center gap-1 mr-1 text-[11px] text-muted-foreground">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="size-6 flex items-center justify-center rounded hover:bg-muted text-muted-foreground disabled:opacity-30"
              >
                <ArrowLeftIcon className="size-3" />
              </button>
              <span>
                {currentPage} / {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
                disabled={currentPage >= pageCount}
                className="size-6 flex items-center justify-center rounded hover:bg-muted text-muted-foreground disabled:opacity-30"
              >
                <ArrowRightIcon className="size-3" />
              </button>
            </div>
          )}

          {/* Source toggle */}
          <Button
            variant={showSource ? 'secondary' : 'ghost'}
            size="icon-xs"
            onClick={() => setShowSource((s) => !s)}
            title={showSource ? 'Show PDF' : 'View Typst source'}
          >
            <CodeIcon className="size-3.5" />
          </Button>

          {/* Download button */}
          <Button
            size="xs"
            variant="outline"
            onClick={handleDownload}
            disabled={!pdfBytes || compiling}
            className="gap-1 text-xs ml-0.5"
          >
            <DownloadSimpleIcon className="size-3.5" />
            <span>Download</span>
          </Button>
        </div>
      </div>

      {/* Error banner */}
      {errorText && (
        <div className="flex items-start gap-2 bg-destructive/10 border-b border-destructive/20 px-3 py-2 text-xs text-destructive">
          <WarningCircleIcon className="size-4 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Typst compilation failed</p>
            <p className="font-mono text-[11px] break-words opacity-90">{errorText}</p>
          </div>
        </div>
      )}

      {/* Main Preview Area */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto overflow-x-auto p-4 flex flex-col items-center justify-start min-h-0 select-text"
      >
        {showSource ? (
          <div className="w-full h-full p-2">
            <pre className="w-full h-full p-4 rounded-xl border border-border/80 bg-background/90 font-mono text-xs leading-relaxed text-foreground overflow-auto select-text">
              {typstSource}
            </pre>
          </div>
        ) : pdfUrl ? (
          <div className={cn('shadow-2xl rounded-sm border border-border/40 overflow-hidden bg-white', continuous ? 'my-2' : 'my-auto')}>
            <Document
              file={pdfUrl}
              onLoadSuccess={({ numPages }) => setPageCount(numPages)}
              loading={
                <div className="flex items-center justify-center p-20 text-xs text-muted-foreground gap-2">
                  <SpinnerGapIcon className="size-4 animate-spin text-primary" />
                  <span>Rendering PDF preview…</span>
                </div>
              }
              error={
                <div className="p-12 text-center text-xs text-destructive">
                  Failed to render PDF preview.
                </div>
              }
            >
              {continuous ? Array.from({ length: pageCount }, (_, index) => (
                <Page
                  key={index + 1}
                  pageNumber={index + 1}
                  scale={scale}
                  renderTextLayer
                  renderAnnotationLayer
                  className="mb-4 last:mb-0"
                />
              )) : (
                <Page
                  pageNumber={currentPage}
                  scale={scale}
                  renderTextLayer
                  renderAnnotationLayer
                />
              )}
            </Document>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground p-8 my-auto">
            <SpinnerGapIcon className="size-8 animate-spin text-primary/60 mb-3" />
            <p className="text-xs font-medium">Compiling Typst document…</p>
            <p className="text-[11px] text-muted-foreground/70 mt-1 max-w-xs">
              Your changes in the Plate editor are compiled to Typst PDF in real time via WebAssembly.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

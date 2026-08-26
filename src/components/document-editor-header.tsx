'use client';

import * as React from 'react';
import { Link } from '@tanstack/react-router';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import { NodeApi } from 'platejs';
import {
  ArrowLeftIcon,
  CaretDownIcon,
  CheckCircleIcon,
  ColumnsIcon,
  ExportIcon,
  FileCodeIcon,
  FileDocIcon,
  FileHtmlIcon,
  FilePdfIcon,
  FileTextIcon,
  ListBulletsIcon,
  MoonIcon,
  SlidersHorizontalIcon,
  SpinnerGapIcon,
  SunIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DocumentSettingsMenu } from '@/components/document-settings-sheet';
import { useThemeStore } from '@/lib/theme-store';
import { useDocumentStore } from '@/editor/document/store';
import { compilePlateToPdf } from '@/editor/export/typst/compile';
import { plateToTypst } from '@/editor/export/typst/serialize-document';
import { plateToMarkdown } from '@/editor/export/markdown';
import { plateToDocxBlob } from '@/editor/export/docx';
import { plateToHtml } from '@/editor/export/html';
import { downloadBlob } from '@/lib/storage-adapter';
import { cn } from '@/lib/utils';

export type DocumentViewMode = 'editor' | 'split' | 'pdf';

export interface DocumentEditorHeaderProps {
  editor: PlateEditor;
  viewMode: DocumentViewMode;
  onViewModeChange: (mode: DocumentViewMode) => void;
  showFixedToolbar: boolean;
  onToggleFixedToolbar: () => void;
  showBlocksNav?: boolean;
  onToggleBlocksNav?: () => void;
  onOpenExportDialog: () => void;
}

export function DocumentEditorHeader({
  editor,
  viewMode,
  onViewModeChange,
  showBlocksNav,
  onToggleBlocksNav,
  onOpenExportDialog,
}: DocumentEditorHeaderProps) {
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const setTitle = useDocumentStore((s) => s.setTitle);
  const saveStatus = useDocumentStore((s) => s.saveStatus);
  const publishing = useDocumentStore((s) => s.publishing);
  const variables = useDocumentStore((s) => s.variables);

  const theme = useThemeStore((s) => s.resolvedTheme);
  const setTheme = useThemeStore((s) => s.setTheme);

  const [isExporting, setIsExporting] = React.useState(false);

  // Compute live word count and stats
  const stats = React.useMemo(() => {
    try {
      const nodes = editor.children as Value;
      let text = '';
      for (const node of nodes) {
        text += NodeApi.string(node) + ' ';
      }
      const trimmed = text.trim();
      const words = trimmed ? trimmed.split(/\s+/).length : 0;
      const chars = trimmed.length;
      const readMinutes = Math.max(1, Math.ceil(words / 200));
      return { words, chars, readMinutes };
    } catch {
      return { words: 0, chars: 0, readMinutes: 1 };
    }
  }, [editor.children]);

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const handleQuickPdfDownload = async () => {
    setIsExporting(true);
    const toastId = toast.loading('Compiling Typst PDF…');
    try {
      const editorValue = editor.children as Value;
      const result = await compilePlateToPdf(editorValue, {
        title,
        publishing,
        variables,
      });
      const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'document'}.pdf`;
      const blob = new Blob([result.pdf as unknown as BlobPart], { type: 'application/pdf' });
      downloadBlob(blob, filename);
      toast.success('Downloaded Typst PDF', { id: toastId });
    } catch (err) {
      toast.error('Failed to compile PDF: ' + (err instanceof Error ? err.message : String(err)), {
        id: toastId,
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportMarkdown = () => {
    try {
      const editorValue = editor.children as Value;
      const md = plateToMarkdown(editorValue);
      const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'document'}.md`;
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      downloadBlob(blob, filename);
      toast.success('Exported Markdown');
    } catch (err) {
      toast.error('Failed to export Markdown');
    }
  };

  const handleExportDocx = async () => {
    const toastId = toast.loading('Exporting DOCX…');
    try {
      const editorValue = editor.children as Value;
      const blob = await plateToDocxBlob(editorValue, { title });
      const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'document'}.docx`;
      downloadBlob(blob, filename);
      toast.success('Exported Word document', { id: toastId });
    } catch (err) {
      toast.error('Failed to export DOCX', { id: toastId });
    }
  };

  const handleExportHtml = async () => {
    try {
      const editorValue = editor.children as Value;
      const html = await plateToHtml(editorValue);
      const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'document'}.html`;
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      downloadBlob(blob, filename);
      toast.success('Exported HTML');
    } catch (err) {
      toast.error('Failed to export HTML');
    }
  };

  const handleCopyTypstSource = () => {
    try {
      const editorValue = editor.children as Value;
      const { source } = plateToTypst(editorValue, {
        title,
        publishing,
        variables,
      });
      void navigator.clipboard.writeText(source);
      toast.success('Copied Typst source to clipboard');
    } catch (err) {
      toast.error('Failed to copy Typst source');
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 flex h-13 items-center justify-between border-b border-border/60 bg-background/95 px-3.5 backdrop-blur-md">
        {/* Left: Navigation & Document Title */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-2">
          <Link
            to="/home"
            title="Back to documents"
            className="flex items-center justify-center size-8 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0"
          >
            <ArrowLeftIcon className="size-4" />
          </Link>

          {onToggleBlocksNav && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleBlocksNav}
              title={showBlocksNav ? "Hide blocks navigation" : "Show blocks navigation"}
              aria-label="Toggle blocks navigation"
              className={cn(
                "size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0",
                showBlocksNav && "bg-accent/70 text-foreground"
              )}
            >
              <ListBulletsIcon className="size-4" />
            </Button>
          )}

          <div className="h-4 w-px bg-border/60 shrink-0" />

          {/* Inline Editable Header Title */}
          <div className="flex items-center gap-1.5 min-w-0 max-w-sm sm:max-w-md">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Untitled document"
              className="bg-transparent text-sm font-semibold text-foreground truncate outline-none hover:bg-accent/40 focus:bg-accent/60 px-2 py-0.5 rounded-full transition-colors placeholder:text-muted-foreground/40 w-full"
            />
          </div>

          {/* Autosave Status Badge */}
          <div
            aria-live="polite"
            className="flex items-center gap-1 text-[11px] text-muted-foreground select-none shrink-0"
            title="Autosave status"
          >
            {saveStatus === 'saved' && (
              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircleIcon className="size-3.5" />
                <span className="hidden md:inline text-[10px]">Saved</span>
              </span>
            )}
            {saveStatus === 'saving' && (
              <span className="flex items-center gap-1 text-primary">
                <SpinnerGapIcon className="size-3.5 animate-spin" />
                <span className="hidden md:inline text-[10px]">Saving…</span>
              </span>
            )}
            {saveStatus === 'error' && (
              <span className="flex items-center gap-1 text-destructive font-medium">
                <WarningCircleIcon className="size-3.5" />
                <span className="hidden md:inline text-[10px]">Save failed</span>
              </span>
            )}
          </div>
        </div>

        {/* Center: Word count pill */}
        <div className="hidden lg:flex items-center gap-2 text-[11px] text-muted-foreground/80 px-2.5 py-0.5 rounded-full bg-secondary/60 select-none">
          <span>{stats.words} words</span>
          <span className="text-border">•</span>
          <span>{stats.readMinutes} min read</span>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          {/* View Mode Switcher (Editor | Split | PDF) */}
          <div className="hidden sm:flex items-center p-0.5 bg-secondary/60 rounded-full text-xs">
            <button
              type="button"
              onClick={() => onViewModeChange('editor')}
              className={cn(
                'px-2.5 py-1 rounded-full text-xs font-medium transition-all',
                viewMode === 'editor'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Editor
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('split')}
              className={cn(
                'flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-all',
                viewMode === 'split'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              title="Split View: Editor + Live Typst PDF"
            >
              <ColumnsIcon className="size-3" />
              <span>Split</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('pdf')}
              className={cn(
                'flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-all',
                viewMode === 'pdf'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              title="Typst PDF Preview"
            >
              <FilePdfIcon className="size-3" />
              <span>PDF</span>
            </button>
          </div>

          {/* Quick Export Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={isExporting}
              className="flex items-center gap-1.5 h-8.5 px-3.5 rounded-full text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <ExportIcon className="size-3.5" />
              <span className="hidden sm:inline">Export</span>
              <CaretDownIcon className="size-3 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={handleQuickPdfDownload} className="gap-2 text-xs">
                <FilePdfIcon className="size-4 text-rose-500" />
                <div className="flex flex-col">
                  <span className="font-medium">Download PDF</span>
                  <span className="text-[10px] text-muted-foreground">Compiled via Typst WASM</span>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem onClick={handleExportMarkdown} className="gap-2 text-xs">
                <FileTextIcon className="size-4 text-blue-500" />
                <div className="flex flex-col">
                  <span className="font-medium">Export Markdown (.md)</span>
                  <span className="text-[10px] text-muted-foreground">Standard GFM Markdown</span>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem onClick={handleExportDocx} className="gap-2 text-xs">
                <FileDocIcon className="size-4 text-indigo-500" />
                <span>Export Word (.docx)</span>
              </DropdownMenuItem>

              <DropdownMenuItem onClick={handleExportHtml} className="gap-2 text-xs">
                <FileHtmlIcon className="size-4 text-amber-500" />
                <span>Export HTML</span>
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              <DropdownMenuItem onClick={handleCopyTypstSource} className="gap-2 text-xs">
                <FileCodeIcon className="size-4 text-emerald-500" />
                <span>Copy Typst Source</span>
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              <DropdownMenuItem onClick={onOpenExportDialog} className="gap-2 text-xs">
                <SlidersHorizontalIcon className="size-4 text-muted-foreground" />
                <span>More Export Options…</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Document & PDF Settings Menu */}
          <DocumentSettingsMenu />

          {/* Theme Toggle */}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
          </Button>
        </div>
      </header>
    </>
  );
}

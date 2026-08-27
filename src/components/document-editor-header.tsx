'use client';

import * as React from 'react';
import { Link } from '@tanstack/react-router';
import type { PlateEditor } from 'platejs/react';
import type { Value } from 'platejs';
import {
  ArrowLeftIcon,
  CaretDownIcon,
  CheckCircleIcon,
  DotsThreeIcon,
  ExportIcon,
  FileCodeIcon,
  FileDocIcon,
  FileHtmlIcon,
  FilePdfIcon,
  FileTextIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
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
import { DocumentHealthV2 } from '@/components/document-health-v2';
import { useThemeStore } from '@/lib/theme-store';
import { useDocumentStore } from '@/editor/document/store';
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
  onOpenMobileBlocksNav?: () => void;
  onOpenCommandMenu: () => void;
  onRetrySave: () => void;
  onOpenExportDialog: () => void;
}

export function DocumentEditorHeader({
  editor,
  viewMode,
  onViewModeChange,
  showBlocksNav,
  onToggleBlocksNav,
  onOpenMobileBlocksNav,
  showFixedToolbar,
  onToggleFixedToolbar,
  onOpenCommandMenu,
  onRetrySave,
  onOpenExportDialog,
}: DocumentEditorHeaderProps) {
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const publishing = useDocumentStore((s) => s.publishing);
  const variables = useDocumentStore((s) => s.variables);

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const saveStatus = useDocumentStore((s) => s.saveStatus);
  const isDirty = useDocumentStore((s) => s.globalRevision !== s.savedRevision);

  const [isExporting, setIsExporting] = React.useState(false);

  const handleQuickPdfDownload = async () => {
    setIsExporting(true);
    const toastId = toast.loading('Compiling Typst PDF…');
    try {
      const editorValue = editor.children as Value;
      const { compilePlateToPdf } = await import('@/editor/export/typst/compile');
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

  const handleExportMarkdown = async () => {
    try {
      const editorValue = editor.children as Value;
      const { plateToMarkdown } = await import('@/editor/export/markdown');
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
      const { plateToDocxBlob } = await import('@/editor/export/docx');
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
      const { plateToHtml } = await import('@/editor/export/html');
      const html = await plateToHtml(editorValue);
      const filename = `${title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'document'}.html`;
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      downloadBlob(blob, filename);
      toast.success('Exported HTML');
    } catch (err) {
      toast.error('Failed to export HTML');
    }
  };

  const handleCopyTypstSource = async () => {
    try {
      const editorValue = editor.children as Value;
      const { plateToTypst } = await import('@/editor/export/typst/serialize-document');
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
                viewMode === 'split' ? 'hidden 2xl:inline-flex' : 'hidden xl:inline-flex',
                showBlocksNav && "bg-accent/70 text-foreground"
              )}
            >
              <ListBulletsIcon className="size-4" />
            </Button>
          )}

          {onOpenMobileBlocksNav && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenMobileBlocksNav}
              title="Open blocks navigation"
              aria-label="Open blocks navigation"
              className={cn(
                "size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0",
                viewMode === 'split' ? '2xl:hidden' : 'xl:hidden',
              )}
            >
              <ListBulletsIcon className="size-4" />
            </Button>
          )}

          <div className="h-4 w-px bg-border/60 shrink-0" />

          {/* The page title below is the only title editing surface. */}
          <div className="min-w-0 max-w-sm sm:max-w-md px-2">
            <span className="block truncate text-sm font-semibold text-foreground">
              {title}
            </span>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          <DocumentHealthV2 editor={editor} onRetrySave={onRetrySave} />
          <SaveStatusIndicator saveStatus={saveStatus} isDirty={isDirty} />

          {/* View Mode Switcher (Editor | Split | PDF) */}
          <div className="hidden sm:flex absolute left-1/2 -translate-x-1/2 items-center p-1 bg-secondary/60 rounded-full text-sm">
            <button
              type="button"
              onClick={() => onViewModeChange('editor')}
              className={cn(
                'px-4 py-2 rounded-full text-sm font-medium transition-all',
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
                'px-4 py-2 rounded-full text-sm font-medium transition-all',
                viewMode === 'split'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              title="Split View: Editor + Live Typst PDF"
            >
              Split
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('pdf')}
              className={cn(
                'px-4 py-2 rounded-full text-sm font-medium transition-all',
                viewMode === 'pdf'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              title="Typst PDF Preview"
            >
              PDF
            </button>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex sm:hidden items-center gap-1 h-8 px-2.5 rounded-full bg-secondary/60 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              aria-label="Change document view"
            >
              {viewMode === 'editor' ? 'Editor' : viewMode === 'split' ? 'Split' : 'PDF'}
              <CaretDownIcon className="size-3 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-32">
              <DropdownMenuItem onClick={() => onViewModeChange('editor')}>Editor</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onViewModeChange('pdf')}>PDF preview</DropdownMenuItem>
              <DropdownMenuItem disabled onClick={() => onViewModeChange('split')}>Split view</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex items-center justify-center size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              aria-label="More options"
            >
              <DotsThreeIcon className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={onOpenCommandMenu}>
                <MagnifyingGlassIcon className="size-4" />
                Command palette
                <span className="ml-auto text-xs text-muted-foreground">⌘⇧K</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onToggleFixedToolbar}>
                {showFixedToolbar ? 'Hide fixed toolbar' : 'Show fixed toolbar'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setTheme('light')}>
                <SunIcon className="size-4" />
                Light theme
                {theme === 'light' && <span className="ml-auto">✓</span>}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('dark')}>
                <MoonIcon className="size-4" />
                Dark theme
                {theme === 'dark' && <span className="ml-auto">✓</span>}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('system')}>
                System theme
                {theme === 'system' && <span className="ml-auto">✓</span>}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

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

        </div>
      </header>
    </>
  );
}

function SaveStatusIndicator({
  saveStatus,
  isDirty,
}: {
  saveStatus: ReturnType<typeof useDocumentStore.getState>['saveStatus'];
  isDirty: boolean;
}) {
  const status = saveStatus === 'saving'
    ? { label: 'Saving', Icon: SpinnerGapIcon, className: 'text-muted-foreground' }
    : saveStatus === 'saved' && !isDirty
      ? { label: 'Saved', Icon: CheckCircleIcon, className: 'text-emerald-600 dark:text-emerald-400' }
      : saveStatus === 'conflict'
        ? { label: 'Conflict', Icon: WarningCircleIcon, className: 'text-amber-600 dark:text-amber-400' }
        : saveStatus === 'error'
          ? { label: 'Save failed', Icon: WarningCircleIcon, className: 'text-destructive' }
          : isDirty
            ? { label: 'Unsaved', Icon: WarningCircleIcon, className: 'text-amber-600 dark:text-amber-400' }
            : { label: 'Ready', Icon: CheckCircleIcon, className: 'text-muted-foreground' };

  return (
    <div
      className={cn('flex h-8 items-center gap-1.5 rounded-full px-2 text-xs font-medium', status.className)}
      role="status"
      aria-live="polite"
      aria-label={`Document status: ${status.label}`}
      title={`Document status: ${status.label}`}
    >
      <status.Icon className={cn('size-3.5', saveStatus === 'saving' && 'animate-spin motion-reduce:animate-none')} />
      <span className="hidden lg:inline">{status.label}</span>
    </div>
  );
}

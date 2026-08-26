import { useCallback, useState } from 'react';
import { Link } from '@tanstack/react-router';
import 'katex/dist/katex.min.css';

import { Plate } from 'platejs/react';
import {
  ArrowLeftIcon,
  CheckCircleIcon,
  ExportIcon,
  MoonIcon,
  SpinnerGapIcon,
  SunIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { ExportDialog } from '@/components/export-dialog';
import { Button } from '@/components/ui/button';
import { useUnderleafEditor } from '@/editor/create-editor';
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { useThemeStore } from '@/lib/theme-store';

/**
 * The primary Underleaf editing surface: a V2 UnderleafDocument hydrated into
 * a Plate editor. Both document routes (/new and /compose) render this page.
 *
 * The editor owns content (`editor.children`); this component owns metadata
 * UI (title, save status, export modal).
 */
export function DocumentEditorPage() {
  const document = useDocument();

  if (!document.isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <SpinnerGapIcon className="size-4 animate-spin text-primary" />
          <span>Loading document…</span>
        </div>
      </div>
    );
  }

  if (document.errorReason === 'legacy-format') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-base font-semibold text-foreground">Legacy document format</p>
        <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
          This document was created with an older Underleaf format. The new
          Plate-native editor cannot load it; reopen it after the format
          migration, or start a new document.
        </p>
        <Link to="/" className="mt-2">
          <Button variant="outline" size="sm">
            Back to Documents
          </Button>
        </Link>
      </div>
    );
  }

  if (document.errorReason) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-base font-semibold text-foreground">Unable to open document</p>
        <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
          The document could not be loaded because its saved format is invalid
          or the network request failed.
        </p>
        <Link to="/" className="mt-2">
          <Button variant="outline" size="sm">
            Back to Documents
          </Button>
        </Link>
      </div>
    );
  }

  return <DocumentEditor document={document} />;
}

function DocumentEditor({ document }: { document: UseDocumentResult }) {
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange } = useDocumentAutosave(editor);
  const [exportOpen, setExportOpen] = useState(false);

  const theme = useThemeStore((s) => s.resolvedTheme);
  const setTheme = useThemeStore((s) => s.setTheme);

  const handleTitleChange = useCallback(
    (title: string) => {
      document.setTitle(title.slice(0, 500));
    },
    [document]
  );

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 flex h-13 items-center justify-between border-b border-border/60 bg-background/95 px-4 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/"
            title="Back to documents"
            className="flex items-center justify-center size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          >
            <ArrowLeftIcon className="size-4" />
          </Link>

          <div className="h-4 w-px bg-border/60" />

          {/* Header title breadcrumb */}
          <span className="max-w-[240px] sm:max-w-xs truncate text-xs font-medium text-muted-foreground">
            {document.title || 'Untitled document'}
          </span>

          {/* Save Status Badge */}
          <div
            aria-live="polite"
            className="flex items-center gap-1 text-[11px] text-muted-foreground ml-1 select-none"
            title="Autosave status"
          >
            {document.saveStatus === 'saved' && (
              <>
                <CheckCircleIcon className="size-3.5 text-emerald-500" />
                <span className="hidden sm:inline">Saved</span>
              </>
            )}
            {document.saveStatus === 'saving' && (
              <>
                <SpinnerGapIcon className="size-3.5 animate-spin text-primary" />
                <span className="hidden sm:inline">Saving…</span>
              </>
            )}
            {document.saveStatus === 'error' && (
              <>
                <WarningCircleIcon className="size-3.5 text-destructive" />
                <span className="text-destructive font-medium hidden sm:inline">Save failed</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
          </Button>

          <Button
            size="sm"
            onClick={() => setExportOpen(true)}
            className="gap-1.5 shadow-xs"
          >
            <ExportIcon className="size-3.5" />
            <span>Export</span>
          </Button>
        </div>
      </header>

      {/* Editor Body Canvas */}
      <div className="flex-1 overflow-y-auto">
        <main className="mx-auto w-full max-w-[850px] px-8 sm:px-14 py-12">
          <div className="mb-6">
            <input
              value={document.title}
              onChange={(event) => handleTitleChange(event.target.value)}
              aria-label="Document title"
              placeholder="Untitled document"
              className="w-full border-0 bg-transparent p-0 text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight font-heading text-foreground outline-none placeholder:text-muted-foreground/30"
            />
          </div>

          <Plate editor={editor} onValueChange={onValueChange}>
            <EditorContainer className="min-h-[500px]">
              <Editor
                variant="default"
                placeholder="Start writing, or type '/' for commands…"
                spellCheck
              />
            </EditorContainer>
          </Plate>
        </main>
      </div>

      {/* Export Dialog */}
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        editor={editor}
      />
    </div>
  );
}

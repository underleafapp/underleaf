'use client';

import { Link } from '@tanstack/react-router';
import {
  CaretLeftIcon,
  ClockCounterClockwiseIcon,
  ExportIcon,
  MagnifyingGlassIcon,
  SidebarSimpleIcon,
} from '@phosphor-icons/react';

import { inDesktopApp } from '@/features/local/local-home-client';
import { Button } from '@/components/ui/button';
import { DocumentTitle } from '@/components/document-title';

/** Every icon button in the header: ghost, muted until hovered, pressed while its panel is open. */
const HEADER_ICON_BUTTON = 'size-8 shrink-0 text-muted-foreground hover:text-foreground aria-pressed:bg-fill-pressed aria-pressed:text-foreground';

export interface DocumentEditorHeaderProps {
  onOpenCommandMenu: () => void;
  onOpenExportDialog: () => void;
  onOpenVersionHistory?: () => void;
  /** Whether the version history is showing. */
  versionHistoryOpen?: boolean;
  /** Whether the side panel (insert, format, style, page, info) is showing. */
  pageSettingsOpen?: boolean;
  /** Absent when the document cannot be edited. */
  onTogglePageSettings?: () => void;
  /** A draft kept in this browser: back goes to the website, not the folder. */
  inBrowser?: boolean;
}

export function DocumentEditorHeader({
  onOpenCommandMenu,
  onOpenExportDialog,
  onOpenVersionHistory,
  versionHistoryOpen = false,
  pageSettingsOpen = false,
  onTogglePageSettings,
  inBrowser = false,
}: DocumentEditorHeaderProps) {
  return (
    <>
      <header
        data-translucent="true"
        data-app-drag
        className="sticky top-0 z-30 relative flex h-13 items-center justify-between px-2.5 sm:px-3.5 shrink-0 mac-app:pl-[84px] sm:mac-app:pl-[84px]"
      >
        {/* Left: back to the folder's documents; in the desktop app the Open window is a window of its own (File > Open). */}
        {inDesktopApp() ? <div className="shrink-0" /> : (
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              render={<Link to="/" />}
              nativeButton={false}
              title={inBrowser ? 'Underleaf home' : 'All documents'}
              className="text-muted-foreground hover:text-foreground"
            >
              <CaretLeftIcon className="size-4" />
              <span className="hidden sm:inline">{inBrowser ? 'Home' : 'Documents'}</span>
            </Button>
          </div>
        )}

        {/* Center: Document Title */}
        {/* On phones the title takes the space between the two button groups instead of sitting under them. */}
        <DocumentTitle
          editable={Boolean(onTogglePageSettings)}
          className="min-w-0 flex-1 px-1 font-title text-base text-foreground sm:absolute sm:left-1/2 sm:w-auto sm:max-w-[340px] sm:flex-none sm:-translate-x-1/2 md:max-w-md"
        />

        {/* Right: Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-1 sm:ml-2">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenCommandMenu}
            title="Command palette (⌘⇧K)"
            aria-label="Command palette"
            className={HEADER_ICON_BUTTON}
          >
            <MagnifyingGlassIcon className="size-4" />
          </Button>

          {onOpenVersionHistory && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenVersionHistory}
              title="Version history (⌘⌥Y)"
              aria-label="Version history"
              aria-pressed={versionHistoryOpen}
              className={HEADER_ICON_BUTTON}
            >
              <ClockCounterClockwiseIcon className="size-4" />
            </Button>
          )}

          {/* A toolbar icon like the others, as in a native window's toolbar, not a call-to-action pill. */}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenExportDialog}
            title="Download a PDF or the Underleaf file (⇧⌘E)"
            aria-label="Download"
            data-tour="export"
            className={HEADER_ICON_BUTTON}
          >
            <ExportIcon className="size-4" />
          </Button>

          {onTogglePageSettings && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onTogglePageSettings}
              title={pageSettingsOpen ? 'Hide panel' : 'Show panel'}
              aria-label="Side panel"
              aria-pressed={pageSettingsOpen}
              className={HEADER_ICON_BUTTON}
            >
              <SidebarSimpleIcon className="size-4 -scale-x-100" />
            </Button>
          )}

        </div>
      </header>
    </>
  );
}

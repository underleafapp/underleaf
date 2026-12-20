'use client';

import { Link } from '@tanstack/react-router';
import {
  CaretLeftIcon,
  ClockCounterClockwiseIcon,
  ExportIcon,
  FilesIcon,
  ListIcon,
  MagnifyingGlassIcon,
  SidebarSimpleIcon,
} from '@underleaf/document-export/product-icons';

import { useDocumentStore } from '@/editor/document/store';
import { UpdateCorner } from '@/features/app-update/update-corner';
import { inDesktopApp } from '@/features/local/local-home-client';
import { Button } from '@/components/ui/button';
import { DocumentTitle } from '@/components/document-title';
import type { SidebarSide } from '@/features/page-settings/sidebar-side';
import { desktopApp } from '@/lib/desktop-app';
import { cn } from '@/lib/utils';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';

/** Every icon button in the header: ghost, muted until hovered, pressed while its panel is open. */
export const HEADER_ICON_BUTTON = 'size-8 shrink-0 text-muted-foreground hover:text-foreground aria-pressed:bg-fill-pressed aria-pressed:text-foreground';

export interface DocumentEditorHeaderProps {
  onOpenCommandMenu: () => void;
  onOpenExportDialog: () => void;
  onOpenVersionHistory?: () => void;
  /** Whether the version history is showing. */
  versionHistoryOpen?: boolean;
  /** Whether the sidebar is showing. */
  pageSettingsOpen?: boolean;
  /** Absent when the document cannot be edited. */
  onTogglePageSettings?: () => void;
  /** The Share button, where the document can be shared (the app). */
  share?: ReactNode;
}

/**
 * Windows, where the header is the window's title bar: the app's menu (File, Edit, Format, View…) opens
 * from this button under the window's left corner, as in the system's own apps. Alt opens it too.
 */
function AppMenuButton() {
  const app = desktopApp();
  if (!app?.titlebarOverlay || !app.showAppMenu) return <div className="shrink-0" />;
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    void app.showAppMenu?.(box.left, box.bottom + 4);
  };
  return (
    <Button variant="ghost" size="icon-sm" onClick={open} title="Menu (Alt)" aria-label="Menu" className={HEADER_ICON_BUTTON}>
      <ListIcon className="size-4" />
    </Button>
  );
}

function SaveStatusPill({ inBrowser }: { inBrowser: boolean }) {
  const status = useDocumentStore((s) =>
    s.saveStatus === 'error'
      ? 'error'
      : s.saveStatus === 'saving' || s.globalRevision !== s.savedRevision
        ? 'saving'
        : 'saved',
  );
  if (inBrowser) return null;
  const label = status === 'error' ? 'Save failed' : status === 'saving' ? 'Saving…' : 'Saved';
  return (
    <span
      role="status"
      className={cn(
        'hidden shrink-0 text-xs sm:inline-block [-webkit-app-region:no-drag]',
        status === 'error' ? 'text-destructive font-medium' : 'text-muted-foreground',
      )}
    >
      {label}
    </span>
  );
}

export function DocumentEditorHeader({
  editable,
  inBrowser = false,
  className,
  style,
  side,
  docked,
  tabsOpen,
  onToggleTabs,
}: {
  editable: boolean;
  inBrowser?: boolean;
  className?: string;
  side?: SidebarSide;
  docked?: boolean;
  tabsOpen?: boolean;
  onToggleTabs?: () => void;
  /** Margins that keep the title clear beside the side panel. */
  style?: CSSProperties;
}) {
  return (
    <>
      <header
        data-translucent="true"
        data-app-drag
        style={style}
        className={cn(
          'relative z-30 flex h-13 shrink-0 items-center gap-1.5 px-2.5 sm:px-3.5 mac-app:pl-[84px] sm:mac-app:pl-[84px]',
          side === 'left' && !docked && 'pl-20 sm:pl-22 mac-app:pl-[156px]',
          !docked && side !== 'left' && 'pr-44 sm:pr-56 lg:pr-72 win-app:pr-[24rem]',
          docked && side === 'left' && 'pr-44 sm:pr-56 lg:pr-60 win-app:pr-96',
          className,
        )}
      >
        {/* Left: back to the folder's documents; in the desktop app the Open window is a window of its own (File > Open). */}
        {inDesktopApp() ? <AppMenuButton /> : (
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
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

        {onToggleTabs && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onToggleTabs}
            aria-label="Tabs and outline"
            aria-pressed={tabsOpen}
            title={tabsOpen ? 'Hide tabs and outline' : 'Show tabs and outline'}
            className="h-7 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground aria-pressed:bg-fill-pressed aria-pressed:text-foreground [-webkit-app-region:no-drag]"
          >
            <FilesIcon className="size-3.5" />
            <span className="hidden md:inline">Tabs</span>
          </Button>
        )}

        {/* Document title and subtle live save status, Claude Docs style. */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <DocumentTitle
            editable={editable}
            className="min-w-0 max-w-md px-1 font-title text-base font-medium text-foreground"
          />
          <SaveStatusPill inBrowser={inBrowser} />
        </div>

        {/* The actions live in a corner of the window of their own (HeaderActions), over the side panel's top bar when it is open. */}
      </header>
    </>
  );
}

/**
 * The window's actions: history and download always in the right-hand corner, and search with the side panel's
 * toggle in the corner on the panel's side, in the panel's top bar while it is open. None of them move when the panel does.
 */
export function HeaderActions({
  onOpenCommandMenu,
  onOpenExportDialog,
  onOpenVersionHistory,
  versionHistoryOpen = false,
  pageSettingsOpen = false,
  onTogglePageSettings,
  share,
  side,
}: DocumentEditorHeaderProps & { side: SidebarSide }) {
  const actions = (
    <>
          <UpdateCorner />
          {share}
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


          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenExportDialog}
            title="Export document (⇧⌘E)"
            aria-label="Export"
            data-tour="export"
            className={HEADER_ICON_BUTTON}
          >
            <ExportIcon className="size-4" />
          </Button>

    </>
  );
  // Search goes with the panel's toggle, on whichever side the panel docks.
  const toggle = (
    <>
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
          {onTogglePageSettings && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onTogglePageSettings}
              title={pageSettingsOpen ? 'Hide sidebar' : 'Show sidebar'}
              aria-label="Sidebar" aria-expanded={pageSettingsOpen}
              data-open={pageSettingsOpen || undefined}
              className={cn(HEADER_ICON_BUTTON, 'aria-expanded:bg-transparent aria-expanded:hover:bg-fill-hover')}
            >
              <SidebarSimpleIcon className={cn('size-4', side === 'right' && '-scale-x-100')} />
            </Button>
          )}
    </>
  );
  const group = 'absolute top-0 z-40 flex h-13 items-center gap-0.5 sm:gap-1 print:hidden';
  // On Windows the caption buttons sit in the right-hand corner; the window's own buttons go beside them.
  const right = 'right-2.5 sm:right-3.5 win-app:right-[calc(var(--titlebar-inset-right,138px)+0.375rem)] sm:win-app:right-[calc(var(--titlebar-inset-right,138px)+0.375rem)]';
  if (side === 'right') {
    return (
      <div data-app-drag className={cn(group, right)}>
        {actions}
        {toggle}
      </div>
    );
  }
  // With the panel on the left its toggle and search go with it, beside the window's own buttons; history and
  // download keep their place on the right, where they are with the panel on the right.
  return (
    <>
      <div data-app-drag className={cn(group, 'left-2.5 sm:left-3.5 mac-app:left-[84px] sm:mac-app:left-[84px] win-app:left-12 sm:win-app:left-13')}>{toggle}</div>
      <div data-app-drag className={cn(group, right)}>{actions}</div>
    </>
  );
}

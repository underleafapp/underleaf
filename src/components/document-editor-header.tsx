import { Link } from '@tanstack/react-router';
import {
  CaretLeftIcon,
  ExportIcon,
  ListIcon,
  MagnifyingGlassIcon,
  SidebarSimpleIcon,
} from '@underleaf/document-export/product-icons';

import { UpdateCorner } from '@/features/app-update/update-corner';
import { inDesktopApp } from '@/features/local/local-home-client';
import { Button } from '@/components/ui/button';
import { DocumentTitle } from '@/components/document-title';
import { SaveNotice } from '@/components/save-notice';
import type { SidebarSide } from '@/features/page-settings/sidebar-side';
import { desktopApp } from '@/lib/desktop-app';
import { modDisplay } from '@/lib/platform';
import { cn } from '@/lib/utils';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';

/** Every icon button in the header: ghost, muted until hovered, pressed while its panel is open. */
export const HEADER_ICON_BUTTON = 'size-8 shrink-0 text-muted-foreground hover:text-foreground aria-pressed:bg-fill-pressed aria-pressed:text-foreground';

export interface DocumentEditorHeaderProps {
  onOpenCommandMenu: () => void;
  onOpenExportDialog: () => void;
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

export function DocumentEditorHeader({
  editable,
  inBrowser = false,
  className,
  style,
  titleCenterPx,
  onRetrySave,
  side,
  panelDocked,
}: {
  editable: boolean;
  inBrowser?: boolean;
  className?: string;
  /** Where the page's middle is, from the header's left edge: the title is centered over the page, not the window. */
  titleCenterPx?: number;
  /** Saves again after a failure. */
  onRetrySave: () => void;
  /** Margins that keep the title centered on the desk beside the side panel. */
  style?: CSSProperties;
  /** Which side the panel docks to, so the back link clears left-side header actions outside the desktop app. */
  side?: SidebarSide;
  /** Whether the side panel is docked beside the editor column (already offsetting the header via margin). */
  panelDocked?: boolean;
}) {
  return (
    <>
      <header
        data-app-drag
        style={style}
        className={cn(
          'sticky top-0 z-30 relative flex h-13 items-center justify-between px-2.5 sm:px-3.5 shrink-0 mac-app:pl-[84px] sm:mac-app:pl-[84px]',
          !inDesktopApp() && side === 'left' && !panelDocked && (editable ? 'pl-[88px] sm:pl-[92px]' : 'pl-12 sm:pl-[52px]'),
          className,
        )}
      >
        {/* The desktop library has its own window (File > All Documents). */}
        {inDesktopApp() ? <AppMenuButton /> : (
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
        <div
          style={titleCenterPx === undefined ? undefined : { left: titleCenterPx }}
          className="flex min-w-0 flex-1 items-baseline gap-2 sm:absolute sm:left-1/2 sm:max-w-[340px] sm:flex-none sm:-translate-x-1/2 md:max-w-md"
        >
          <DocumentTitle editable={editable} className="min-w-0 px-1 font-title text-base text-foreground" />
          <SaveNotice onRetry={onRetrySave} />
        </div>

        {/* The actions live in a corner of the window of their own (HeaderActions), over the side panel's top bar when it is open. */}
      </header>
    </>
  );
}

/**
 * The window's actions: share and export stay in the right-hand corner, and search with the side panel's
 * toggle in the corner on the panel's side, in the panel's top bar while it is open. None of them move when the panel does.
 */
export function HeaderActions({
  onOpenCommandMenu,
  onOpenExportDialog,
  pageSettingsOpen = false,
  onTogglePageSettings,
  share,
  side,
}: DocumentEditorHeaderProps & { side: SidebarSide }) {
  const actions = (
    <>
      <UpdateCorner />
      {share}

      <Button
        variant="ghost"
        size="sm"
        onClick={onOpenExportDialog}
        title={`Export document (${modDisplay('Cmd+Shift+E')})`}
        aria-label="Export"
        data-tour="export"
        className="h-8 shrink-0 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
      >
        <ExportIcon className="size-4" />
        <span className="hidden sm:inline">Export</span>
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
        title={`Command palette (${modDisplay('Cmd+K')})`}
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
  const group = 'absolute top-0 z-40 flex h-13 items-center gap-1 sm:gap-1.5 print:hidden';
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
  // With the panel on the left its toggle and search go with it, beside the window's own buttons; the other
  // actions keep their place on the right, where they are with the panel on the right.
  return (
    <>
      <div data-app-drag className={cn(group, 'left-2.5 sm:left-3.5 mac-app:left-[84px] sm:mac-app:left-[84px] win-app:left-12 sm:win-app:left-13')}>{toggle}</div>
      <div data-app-drag className={cn(group, right)}>{actions}</div>
    </>
  );
}

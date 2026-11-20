'use client';

import { hasCloudFeatures } from '@/lib/product-mode';
import * as React from 'react';
import { Link } from '@tanstack/react-router';
import {
  ClockCounterClockwiseIcon,
  DotsThreeIcon,
  ExportIcon,
  HouseSimpleIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  SidebarSimpleIcon,
  UsersIcon,
} from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useThemeStore } from '@/lib/theme-store';
import { useDocumentStore } from '@/editor/document/store';
import { ExternalChangeIndicator } from './external-change-indicator';

const ShareDialog = React.lazy(() => import('@/features/sharing/share-dialog').then((module) => ({ default: module.ShareDialog })));

/** Every icon button in the header: ghost, muted until hovered, pressed while its panel is open. */
const HEADER_ICON_BUTTON = 'size-8 shrink-0 text-muted-foreground hover:text-foreground aria-pressed:bg-fill-pressed aria-pressed:text-foreground';

export interface DocumentEditorHeaderProps {
  onOpenOutline?: () => void;
  /** Whether the document outline is showing. */
  outlineOpen?: boolean;
  onOpenCommandMenu: () => void;
  onOpenExportDialog: () => void;
  onOpenVersionHistory?: () => void;
  /** Whether the side panel (insert, format, style, page, info) is showing. */
  pageSettingsOpen?: boolean;
  /** Absent when the document cannot be edited. */
  onTogglePageSettings?: () => void;
}

export function DocumentEditorHeader({
  onOpenOutline,
  outlineOpen = false,
  onOpenCommandMenu,
  onOpenExportDialog,
  onOpenVersionHistory,
  pageSettingsOpen = false,
  onTogglePageSettings,
}: DocumentEditorHeaderProps) {
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  // Local-file sessions are private to whoever opened the file.
  const documentId = useDocumentStore((s) => (s.live.sessionId ? null : s.id));
  const role = useDocumentStore((s) => s.role);
  const [shareOpen, setShareOpen] = React.useState(false);

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <>
      <header
        data-translucent="true"
        className="sticky top-0 z-30 relative flex h-13 items-center justify-between bg-desk px-2.5 sm:px-3.5 shrink-0"
      >
        {/* Left: Home Link */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {hasCloudFeatures() && <Link
            to="/home"
            title="All documents"
            aria-label="All documents"
            className="inline-flex items-center gap-1.5 h-8 px-2 rounded-md text-ui font-medium text-muted-foreground hover:bg-fill-hover hover:text-foreground transition-colors shrink-0 cursor-pointer"
          >
            <HouseSimpleIcon className="size-4" />
            <span>Home</span>
          </Link>}
        </div>

        {/* Center: Document Title */}
        {/* On phones the title takes the space between the two button groups instead of sitting under them. */}
        <span className="min-w-0 flex-1 truncate px-1 font-title text-base text-foreground pointer-events-none select-none sm:absolute sm:left-1/2 sm:max-w-[340px] sm:flex-none sm:-translate-x-1/2 sm:px-0 md:max-w-md">
          {title}
          <ExternalChangeIndicator />
        </span>


        {/* Right: Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-1 sm:ml-2">
          {onOpenOutline && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenOutline}
              title={outlineOpen ? 'Hide outline' : 'Show outline'}
              aria-label="Document outline"
              aria-pressed={outlineOpen}
              className={HEADER_ICON_BUTTON}
            >
              <ListBulletsIcon className="size-4" />
            </Button>
          )}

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

          {role === 'viewer' && (
            <span className="hidden sm:inline-flex h-6 items-center rounded-md bg-fill-pressed px-2 text-xs text-muted-foreground" title="You can view this document but not edit it">
              View only
            </span>
          )}

          {/* Sharing is a cloud feature; the local editor edits one file on this computer. */}
          {documentId && hasCloudFeatures() && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShareOpen(true)}
              title="Share with teammates"
              aria-label="Share document"
              className="h-8 gap-1.5 px-2.5 text-muted-foreground hover:text-foreground shrink-0"
            >
              <UsersIcon className="size-4" />
              <span className="hidden sm:inline">Share</span>
            </Button>
          )}

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenExportDialog}
            title="Export document"
            aria-label="Export document"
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

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="More options"
                  title="More options"
                  className={HEADER_ICON_BUTTON}
                >
                  <DotsThreeIcon className="size-5" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-56">
              {onOpenOutline && (
                <DropdownMenuItem onClick={onOpenOutline}>
                  <ListBulletsIcon className="size-4" />
                  {outlineOpen ? 'Hide outline' : 'Show outline'}
                </DropdownMenuItem>
              )}
              {onTogglePageSettings && (
                <DropdownMenuItem onClick={onTogglePageSettings}>
                  <SidebarSimpleIcon className="size-4 -scale-x-100" />
                  {pageSettingsOpen ? 'Hide panel' : 'Show panel'}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={onOpenCommandMenu}>
                <MagnifyingGlassIcon className="size-4" />
                Command palette
                <span className="ml-auto text-xs text-muted-foreground">⌘⇧K</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {onOpenVersionHistory && (
                <DropdownMenuItem onClick={onOpenVersionHistory}>
                  <ClockCounterClockwiseIcon className="size-4" />
                  Version history
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={onOpenExportDialog}>
                <ExportIcon className="size-4" />
                Export document
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <MoonIcon className="size-4" />
                  Appearance
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-36">
                  <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as typeof theme)}>
                    <DropdownMenuRadioItem value="system" closeOnClick>System</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="light" closeOnClick>Light</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="dark" closeOnClick>Dark</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      {documentId && shareOpen && (
        <React.Suspense fallback={null}>
          <ShareDialog documentId={documentId} open={shareOpen} onOpenChange={setShareOpen} />
        </React.Suspense>
      )}
    </>
  );
}

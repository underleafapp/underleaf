'use client';

import { Link } from '@tanstack/react-router';
import {
  CaretLeftIcon,
  ClockCounterClockwiseIcon,
  DotsThreeIcon,
  ExportIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  SidebarSimpleIcon,
  SparkleIcon,
} from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import { DocumentTitle } from '@/components/document-title';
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
import { Analytics } from '@/lib/analytics';
import { useTourStore } from '@/features/onboarding/tour-store';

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
  /** A draft kept in this browser: back goes to the website, not the folder. */
  inBrowser?: boolean;
}

export function DocumentEditorHeader({
  onOpenOutline,
  outlineOpen = false,
  onOpenCommandMenu,
  onOpenExportDialog,
  onOpenVersionHistory,
  pageSettingsOpen = false,
  onTogglePageSettings,
  inBrowser = false,
}: DocumentEditorHeaderProps) {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <>
      <header
        data-translucent="true"
        data-app-drag
        className="sticky top-0 z-30 relative flex h-13 items-center justify-between bg-desk px-2.5 sm:px-3.5 shrink-0 mac-app:pl-[84px] sm:mac-app:pl-[84px]"
      >
        {/* Left: back to the folder's documents */}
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

        {/* Center: Document Title */}
        {/* On phones the title takes the space between the two button groups instead of sitting under them. */}
        <DocumentTitle
          editable={Boolean(onTogglePageSettings)}
          className="min-w-0 flex-1 px-1 font-title text-base text-foreground sm:absolute sm:left-1/2 sm:w-auto sm:max-w-[340px] sm:flex-none sm:-translate-x-1/2 md:max-w-md"
        />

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
              <DropdownMenuItem onClick={() => { Analytics.tourStarted(); useTourStore.getState().start(); }}>
                <SparkleIcon className="size-4" />
                Take the tour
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
    </>
  );
}

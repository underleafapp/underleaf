'use client';

import * as React from 'react';
import { Link } from '@tanstack/react-router';
import {
  CheckIcon,
  CursorIcon,
  DotsThreeIcon,
  ExportIcon,
  HouseSimpleIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  SidebarSimpleIcon,
  SunIcon,
} from '@phosphor-icons/react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { useThemeStore } from '@/lib/theme-store';
import { DocumentSettingsMenu } from '@/components/document-settings-sheet';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';
import { isMacOS } from '@/lib/desktop-env';

export interface DocumentEditorHeaderProps {
  showChatSidebar?: boolean;
  onToggleChatSidebar?: () => void;
  onOpenMobileChatSidebar?: () => void;
  onOpenMobileBlocksNav?: () => void;
  showLeftPanel?: boolean;
  onToggleLeftPanel?: () => void;
  onOpenCommandMenu: () => void;
  onOpenExportDialog: () => void;
  documentSettingsOpen?: boolean;
  onDocumentSettingsOpenChange?: (open: boolean) => void;
}

export function DocumentEditorHeader({
  showChatSidebar,
  onToggleChatSidebar,
  onOpenMobileChatSidebar,
  onOpenMobileBlocksNav,
  showLeftPanel,
  onToggleLeftPanel,
  onOpenCommandMenu,
  onOpenExportDialog,
  documentSettingsOpen,
  onDocumentSettingsOpenChange,
}: DocumentEditorHeaderProps) {
  const title = useDocumentStore((s) => s.title) || 'Untitled document';

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const [internalSettingsOpen, setInternalSettingsOpen] = React.useState(false);
  const settingsOpen = documentSettingsOpen ?? internalSettingsOpen;
  const setSettingsOpen = onDocumentSettingsOpenChange ?? setInternalSettingsOpen;

  return (
    <>
      <header
        data-translucent="true"
        data-drag-region={isMacOS() ? true : undefined}
        className="sticky top-0 z-30 relative flex h-13 items-center justify-between bg-[#F5F5F5] dark:bg-background px-2.5 sm:px-3.5 shrink-0 transition-[background-color] duration-150 mac:pl-[76px]"
      >
        {/* Left: Home Link & Sidebar Toggle */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <Link
            to="/home"
            title="All documents"
            aria-label="All documents"
            className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg text-xs font-medium text-muted-foreground hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors shrink-0 cursor-pointer"
          >
            <HouseSimpleIcon className="size-4" />
            <span>Home</span>
          </Link>

          {onToggleLeftPanel && !showLeftPanel && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleLeftPanel}
              title="Show left panel (⌘\)"
              aria-label="Toggle left workspace panel"
              className="hidden md:inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0 cursor-pointer"
            >
              <SidebarSimpleIcon className="size-4" />
            </Button>
          )}
        </div>

        {/* Center: Document Title */}
        <span className="absolute left-1/2 -translate-x-1/2 truncate text-xs sm:text-sm font-semibold text-foreground max-w-[200px] sm:max-w-[340px] md:max-w-md pointer-events-none select-none">
          {title}
        </span>


        {/* Right: Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-1 sm:ml-2">
          {onOpenMobileBlocksNav && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenMobileBlocksNav}
              title="Table of contents / Blocks"
              aria-label="Table of contents"
              className="xl:hidden inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0"
            >
              <ListBulletsIcon className="size-4" />
            </Button>
          )}

          {onOpenMobileChatSidebar && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenMobileChatSidebar}
              title="Open workspace tools"
              aria-label="Open workspace tools"
              className="md:hidden inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0"
            >
              <CursorIcon weight="fill" className="size-4 text-primary" />
            </Button>
          )}

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenCommandMenu}
            title="Command palette (⌘⇧K)"
            aria-label="Command palette"
            className="size-8 rounded-lg text-muted-foreground hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors shrink-0 cursor-pointer"
          >
            <MagnifyingGlassIcon className="size-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? "Switch to light theme" : "Switch to dark theme"}
            aria-label="Toggle theme"
            className="size-8 rounded-lg text-muted-foreground hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
          </Button>

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenExportDialog}
            title="Export document"
            aria-label="Export document"
            className="size-8 rounded-lg text-muted-foreground hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors shrink-0 cursor-pointer"
          >
            <ExportIcon className="size-4" />
          </Button>

          <DocumentSettingsMenu
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            extraItems={
              <>
              {onOpenMobileBlocksNav && (
                <DropdownMenuItem onClick={onOpenMobileBlocksNav} className="xl:hidden">
                  <ListBulletsIcon className="size-4" />
                  Blocks navigation
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={onOpenCommandMenu}>
                <MagnifyingGlassIcon className="size-4" />
                Command palette
                <span className="ml-auto text-xs text-muted-foreground">⌘⇧K</span>
              </DropdownMenuItem>
              {onToggleChatSidebar && (
                <DropdownMenuItem onClick={onToggleChatSidebar}>
                  <CursorIcon className="size-4 text-primary" />
                  {showChatSidebar ? 'Hide workspace tools' : 'Show workspace tools'}
                  <span className="ml-auto text-xs text-muted-foreground">⌘J</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setTheme('light')}>
                <SunIcon className="size-4" />
                Light theme
                {theme === 'light' && <CheckIcon className="ml-auto size-4 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('dark')}>
                <MoonIcon className="size-4" />
                Dark theme
                {theme === 'dark' && <CheckIcon className="ml-auto size-4 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme('system')}>
                System theme
                {theme === 'system' && <CheckIcon className="ml-auto size-4 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onOpenExportDialog}>
                <ExportIcon className="size-4" />
                Export document
              </DropdownMenuItem>
              </>
            }
          >
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="More options"
              title="Document settings & more options"
              className="flex items-center justify-center size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <DotsThreeIcon className="size-5" />
            </Button>
          </DocumentSettingsMenu>

          {onToggleChatSidebar && !showChatSidebar && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleChatSidebar}
              title={showChatSidebar ? "Hide workspace tools" : "Show workspace tools"}
              aria-label="Toggle workspace sidebar"
              className={cn(
                "hidden md:inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors",
                showChatSidebar && "bg-accent/70 text-foreground",
              )}
            >
              <SidebarSimpleIcon className="size-4 -scale-x-100" />
            </Button>
          )}

        </div>
      </header>
    </>
  );
}

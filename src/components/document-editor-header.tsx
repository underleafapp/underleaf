'use client';

import { hasCloudFeatures } from '@/lib/product-mode';
import * as React from 'react';
import { Link } from '@tanstack/react-router';
import {
  DotsThreeIcon,
  ExportIcon,
  HouseSimpleIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  SidebarSimpleIcon,
  SunIcon,
  UsersIcon,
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
import { ExternalChangeIndicator } from './external-change-indicator';

const ShareDialog = React.lazy(() => import('@/features/sharing/share-dialog').then((module) => ({ default: module.ShareDialog })));

export interface DocumentEditorHeaderProps {
  showRightPanel?: boolean;
  onToggleRightPanel?: () => void;
  onOpenMobileBlocksNav?: () => void;
  showLeftPanel?: boolean;
  onToggleLeftPanel?: () => void;
  onOpenCommandMenu: () => void;
  onOpenExportDialog: () => void;
  onOpenVersionHistory?: () => void;
  documentSettingsOpen?: boolean;
  onDocumentSettingsOpenChange?: (open: boolean) => void;
}

export function DocumentEditorHeader({
  showRightPanel,
  onToggleRightPanel,
  onOpenMobileBlocksNav,
  showLeftPanel,
  onToggleLeftPanel,
  onOpenCommandMenu,
  onOpenExportDialog,
  onOpenVersionHistory,
  documentSettingsOpen,
  onDocumentSettingsOpenChange,
}: DocumentEditorHeaderProps) {
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  // Local-file sessions are private to whoever opened the file.
  const documentId = useDocumentStore((s) => (s.live.sessionId ? null : s.id));
  const role = useDocumentStore((s) => s.role);
  const [shareOpen, setShareOpen] = React.useState(false);

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const [internalSettingsOpen, setInternalSettingsOpen] = React.useState(false);
  const settingsOpen = documentSettingsOpen ?? internalSettingsOpen;
  const setSettingsOpen = onDocumentSettingsOpenChange ?? setInternalSettingsOpen;

  return (
    <>
      <header
        data-translucent="true"
        className="sticky top-0 z-30 relative flex h-13 items-center justify-between bg-muted dark:bg-background px-2.5 sm:px-3.5 shrink-0 transition-[background-color] duration-150"
      >
        {/* Left: Home Link & Sidebar Toggle */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {hasCloudFeatures() && <Link
            to="/home"
            title="All documents"
            aria-label="All documents"
            className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg text-xs font-medium text-muted-foreground hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors shrink-0 cursor-pointer"
          >
            <HouseSimpleIcon className="size-4" />
            <span>Home</span>
          </Link>}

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
        {/* On phones the title takes the space between the two button groups instead of sitting under them. */}
        <span className="min-w-0 flex-1 truncate px-1 text-sm font-semibold text-foreground pointer-events-none select-none sm:absolute sm:left-1/2 sm:max-w-[340px] sm:flex-none sm:-translate-x-1/2 sm:px-0 md:max-w-md">
          {title}
          <ExternalChangeIndicator />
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

          {role === 'viewer' && (
            <span className="hidden sm:inline-flex h-6 items-center rounded-md bg-neutral-200/70 dark:bg-neutral-800/70 px-2 text-xs text-muted-foreground" title="You can view this document but not edit it">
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
              className="h-8 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors shrink-0 cursor-pointer"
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
              <DropdownMenuSeparator />
              {onOpenVersionHistory && (
                <DropdownMenuItem onClick={onOpenVersionHistory}>
                  <span className="size-4" />
                  Version history
                </DropdownMenuItem>
              )}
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

          {onToggleRightPanel && !showRightPanel && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleRightPanel}
              title={showRightPanel ? "Hide workspace tools" : "Show workspace tools"}
              aria-label="Toggle workspace sidebar"
              className={cn(
                "hidden md:inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors",
                showRightPanel && "bg-accent/70 text-foreground",
              )}
            >
              <SidebarSimpleIcon className="size-4 -scale-x-100" />
            </Button>
          )}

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

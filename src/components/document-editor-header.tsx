'use client';

import * as React from 'react';
import { Link } from '@tanstack/react-router';
import {
  CursorIcon,
  DotsThreeIcon,
  ExportIcon,
  ListIcon,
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
import { useFolders } from '@/hooks/use-folders';
import { getFolderBreadcrumbs } from '@/types/folder';
import { cn } from '@/lib/utils';

export interface DocumentEditorHeaderProps {
  showChatSidebar?: boolean;
  onToggleChatSidebar?: () => void;
  onOpenMobileChatSidebar?: () => void;
  showAppSidebar?: boolean;
  onToggleAppSidebar?: () => void;
  onOpenMobileAppSidebar?: () => void;
  onOpenCommandMenu: () => void;
  onOpenExportDialog: () => void;
}

export function DocumentEditorHeader({
  showChatSidebar,
  onToggleChatSidebar,
  onOpenMobileChatSidebar,
  showAppSidebar,
  onToggleAppSidebar,
  onOpenMobileAppSidebar,
  onOpenCommandMenu,
  onOpenExportDialog,
}: DocumentEditorHeaderProps) {
  const title = useDocumentStore((s) => s.title) || 'Untitled document';
  const folderId = useDocumentStore((s) => s.folderId);

  const { data: folders = [] } = useFolders();
  const folderBreadcrumbs = React.useMemo(() => getFolderBreadcrumbs(folders, folderId ?? null), [folders, folderId]);

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <>
      <header className="sticky top-0 z-30 relative flex h-13 items-center justify-between border-b border-border/60 bg-background px-3.5 shrink-0">
        {/* Left: Sidebar Toggle, Breadcrumbs & Document Title */}
        <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
          {onToggleAppSidebar && !showAppSidebar && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleAppSidebar}
              title={showAppSidebar ? "Hide sidebar (⌘\\)" : "Show sidebar (⌘\\)"}
              aria-label="Toggle sidebar"
              className={cn(
                "hidden md:inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0 cursor-pointer",
                showAppSidebar && "bg-accent/70 text-foreground"
              )}
            >
              <SidebarSimpleIcon className="size-4" />
            </Button>
          )}

          {onOpenMobileAppSidebar && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenMobileAppSidebar}
              title="Open navigation"
              aria-label="Open navigation"
              className="md:hidden inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0 cursor-pointer"
            >
              <ListIcon className="size-4" />
            </Button>
          )}

          {/* Breadcrumb Navigation */}
          <div className="flex items-center gap-1.5 min-w-0 px-1">
            <Link
              to="/home"
              title="Back to documents"
              className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0"
            >
              Documents
            </Link>
            {folderBreadcrumbs.map((fb) => (
              <React.Fragment key={fb.id}>
                <span className="text-muted-foreground/40 text-xs select-none">/</span>
                <Link
                  to="/home"
                  search={{ folder: fb.id }}
                  title={`Folder: ${fb.name}`}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0 max-w-[100px] truncate"
                >
                  {fb.name}
                </Link>
              </React.Fragment>
            ))}
            <span className="text-muted-foreground/40 text-xs select-none">/</span>
            <span className="truncate text-xs sm:text-sm font-semibold text-foreground max-w-[140px] sm:max-w-[220px] md:max-w-xs">
              {title}
            </span>
          </div>

        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          {onOpenMobileChatSidebar && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenMobileChatSidebar}
              title="Open AI Assistant"
              aria-label="Open AI Assistant"
              className="md:hidden inline-flex size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors shrink-0"
            >
              <CursorIcon weight="fill" className="size-4 text-primary" />
            </Button>
          )}

          <DocumentSettingsMenu
            extraItems={
              <>
              <DropdownMenuItem onClick={onOpenCommandMenu}>
                <MagnifyingGlassIcon className="size-4" />
                Command palette
                <span className="ml-auto text-xs text-muted-foreground">⌘⇧K</span>
              </DropdownMenuItem>
              {onToggleChatSidebar && (
                <DropdownMenuItem onClick={onToggleChatSidebar}>
                  <CursorIcon className="size-4 text-primary" />
                  {showChatSidebar ? 'Hide AI Assistant' : 'Show AI Assistant'}
                  <span className="ml-auto text-xs text-muted-foreground">⌘J</span>
                </DropdownMenuItem>
              )}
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
              className="flex items-center justify-center size-8 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <DotsThreeIcon className="size-5" />
            </Button>
          </DocumentSettingsMenu>

        </div>
      </header>
    </>
  );
}

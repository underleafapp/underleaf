import { lazy, Suspense, useMemo, useState } from 'react';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClockCounterClockwiseIcon,
  CopyIcon,
  DownloadSimpleIcon,
  PencilSimpleIcon,
  FileTextIcon,
  ShareNetworkIcon,
  RobotIcon,
  RowsIcon,
  SidebarSimpleIcon,
  TextTIcon,
} from '@underleaf/document-export/product-icons';
import { useEditorSelector } from 'platejs/react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useCommandMenu, useRegisterCommands, type Command } from '@/components/command-menu-context';
import { EDITOR_ACTIONS } from '@/editor/action-registry';
import type { useUnderleafEditor } from '@/editor/create-editor';
import type { CommandBus } from '@/features/commands/command-bus';
import { usePageViewMode } from '@/features/page-view/view-mode-store';
import { OPEN_SHARE_EVENT } from '@/features/share/open-share';
import { desktopApp } from '@/lib/desktop-app';

const PaletteEditingCommands = lazy(() => import('./palette-editing-commands'));

export function DocumentEditorCommands({
  editor,
  commandBus,
  pageSettingsOpen,
  onExport,
  onAskAgent,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  commandBus: CommandBus;
  /** Absent when the document cannot be edited, which hides the command. */
  pageSettingsOpen?: boolean;
  onExport: () => void;
  /** Only in the local editor, where an agent on this computer can be started. */
  onAskAgent?: () => void;
}) {
  const selection = useEditorSelector((currentEditor) => currentEditor.selection, []);
  const selectedIdsOption = useEditorSelector(
    (currentEditor) => currentEditor.getOption(BlockSelectionPlugin, 'selectedIds'),
    [],
  );
  const blockIds = useMemo(
    () => editor
      .getApi(BlockSelectionPlugin)
      .blockSelection
      .getNodes({ sort: true })
      .map(([node]) => node.id)
      .filter((id): id is string => typeof id === 'string'),
    [editor, selection, selectedIdsOption],
  );
  const selectedBlockIds = useMemo(
    () => {
      if (blockIds.length > 0) return blockIds;

      const topLevelIndex = editor.selection?.anchor.path[0];
      const activeNode = typeof topLevelIndex === 'number' ? editor.children[topLevelIndex] : undefined;
      const activeId = (activeNode as { id?: unknown } | undefined)?.id;
      return typeof activeId === 'string' ? [activeId] : [];
    },
    [editor, selection, blockIds],
  );

  const viewMode = usePageViewMode((state) => state.mode);
  const setViewMode = usePageViewMode((state) => state.setMode);

  const commands = useMemo<Command[]>(() => [
    {
      ...EDITOR_ACTIONS.duplicateBlocks,
      keywords: [...EDITOR_ACTIONS.duplicateBlocks.keywords],
      icon: CopyIcon,
      disabled: blockIds.length === 0,
      onSelect: () => {
        commandBus.execute(EDITOR_ACTIONS.duplicateBlocks.id);
      },
    },
    {
      ...EDITOR_ACTIONS.moveBlockUp,
      keywords: [...EDITOR_ACTIONS.moveBlockUp.keywords],
      icon: ArrowUpIcon,
      disabled: selectedBlockIds.length === 0,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.moveBlockUp.id); },
    },
    {
      ...EDITOR_ACTIONS.moveBlockDown,
      keywords: [...EDITOR_ACTIONS.moveBlockDown.keywords],
      icon: ArrowDownIcon,
      disabled: selectedBlockIds.length === 0,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.moveBlockDown.id); },
    },
    {
      ...EDITOR_ACTIONS.versionHistory,
      keywords: [...EDITOR_ACTIONS.versionHistory.keywords],
      icon: ClockCounterClockwiseIcon,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.versionHistory.id); },
    },
    {
      ...EDITOR_ACTIONS.exportDocument,
      keywords: [...EDITOR_ACTIONS.exportDocument.keywords],
      icon: DownloadSimpleIcon,
      onSelect: onExport,
    },
    ...(desktopApp()?.share ? [{
      id: 'editor.share',
      label: 'Share Link',
      description: 'A read-only link to this document on the web',
      keywords: ['share', 'publish', 'link', 'web', 'send'],
      icon: ShareNetworkIcon,
      onSelect: () => { window.dispatchEvent(new Event(OPEN_SHARE_EVENT)); },
    }] : []),
    ...(desktopApp()?.pdf?.print ? [{
      id: 'editor.print',
      label: 'Print',
      shortcut: '⌘P',
      keywords: ['print', 'paper'],
      icon: FileTextIcon,
      onSelect: () => { commandBus.execute('editor.print'); },
    }] : []),
    ...(pageSettingsOpen === undefined ? [] : [{
      id: 'editor.rename',
      label: 'Rename Document',
      keywords: ['rename', 'title', 'name'],
      icon: PencilSimpleIcon,
      // After the palette has closed and given focus back.
      onSelect: () => { window.setTimeout(() => document.querySelector('[data-tour="title"]')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), 50); },
    }]),
    {
      ...EDITOR_ACTIONS.focusEditor,
      keywords: [...EDITOR_ACTIONS.focusEditor.keywords],
      icon: TextTIcon,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.focusEditor.id); },
    },
    ...(pageSettingsOpen === undefined ? [] : [{
      ...EDITOR_ACTIONS.togglePageSettings,
      keywords: [...EDITOR_ACTIONS.togglePageSettings.keywords],
      icon: SidebarSimpleIcon,
      description: `${pageSettingsOpen ? 'Close' : 'Open'} the sidebar`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.togglePageSettings.id); },
    }]),
    {
      id: 'editor.toggle-view-mode',
      label: viewMode === 'continuous' ? 'Show Pages' : 'Show Continuous',
      description: viewMode === 'continuous' ? 'Lay the document out on pages, as the PDF prints. Pages can be zoomed' : 'One long column with no page breaks, like a web page',
      keywords: ['zoom', 'view', 'continuous', 'pages', 'unpaginated', 'web', 'scroll', 'layout'],
      icon: RowsIcon,
      onSelect: () => setViewMode(viewMode === 'continuous' ? 'pages' : 'continuous'),
    },
    ...(onAskAgent ? [{
      ...EDITOR_ACTIONS.askAgent,
      keywords: [...EDITOR_ACTIONS.askAgent.keywords],
      icon: RobotIcon,
      onSelect: onAskAgent,
    }] : []),
  ], [commandBus, onAskAgent, onExport, pageSettingsOpen, selectedBlockIds, viewMode, setViewMode]);

  useRegisterCommands('Editor', commands);
  const { open } = useCommandMenu();
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  return opened ? (
    <Suspense fallback={null}>
      <PaletteEditingCommands editor={editor} commandBus={commandBus} editable={pageSettingsOpen !== undefined} />
    </Suspense>
  ) : null;
}

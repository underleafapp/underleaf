import { useMemo } from 'react';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClockCounterClockwiseIcon,
  CopyIcon,
  DownloadSimpleIcon,
  ListBulletsIcon,
  RobotIcon,
  SidebarSimpleIcon,
  TextTIcon,
} from '@phosphor-icons/react';
import { useEditorSelector } from 'platejs/react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useRegisterCommands, type Command } from '@/components/command-menu-context';
import { EDITOR_ACTIONS } from '@/editor/action-registry';
import type { useUnderleafEditor } from '@/editor/create-editor';
import type { CommandBus } from '@/features/commands/command-bus';

export function DocumentEditorCommands({
  editor,
  commandBus,
  outlineOpen,
  pageSettingsOpen,
  onExport,
  onAskAgent,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  commandBus: CommandBus;
  outlineOpen: boolean;
  /** Absent when the document cannot be edited, which hides the command. */
  pageSettingsOpen?: boolean;
  onExport: () => void;
  /** Only in the local editor, where an agent on this computer can be started. */
  onAskAgent?: () => void;
}) {
  const selection = useEditorSelector((currentEditor) => currentEditor.selection, []);
  const selectedBlockIds = useMemo(
    () => {
      const blockIds = editor
        .getApi(BlockSelectionPlugin)
        .blockSelection
        .getNodes({ sort: true })
        .map(([node]) => node.id)
        .filter((id): id is string => typeof id === 'string');
      if (blockIds.length > 0) return blockIds;

      const topLevelIndex = editor.selection?.anchor.path[0];
      const activeNode = typeof topLevelIndex === 'number' ? editor.children[topLevelIndex] : undefined;
      const activeId = (activeNode as { id?: unknown } | undefined)?.id;
      return typeof activeId === 'string' ? [activeId] : [];
    },
    [editor, selection],
  );

  const commands = useMemo<Command[]>(() => [
    {
      ...EDITOR_ACTIONS.duplicateBlocks,
      keywords: [...EDITOR_ACTIONS.duplicateBlocks.keywords],
      icon: CopyIcon,
      disabled: selectedBlockIds.length === 0,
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
    {
      ...EDITOR_ACTIONS.focusEditor,
      keywords: [...EDITOR_ACTIONS.focusEditor.keywords],
      icon: TextTIcon,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.focusEditor.id); },
    },
    {
      ...EDITOR_ACTIONS.toggleBlocksOutline,
      keywords: [...EDITOR_ACTIONS.toggleBlocksOutline.keywords],
      icon: ListBulletsIcon,
      description: `${outlineOpen ? 'Close' : 'Open'} the document outline`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.toggleBlocksOutline.id); },
    },
    ...(pageSettingsOpen === undefined ? [] : [{
      ...EDITOR_ACTIONS.togglePageSettings,
      keywords: [...EDITOR_ACTIONS.togglePageSettings.keywords],
      icon: SidebarSimpleIcon,
      description: `${pageSettingsOpen ? 'Close' : 'Open'} the side panel: insert, format, style, page, info`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.togglePageSettings.id); },
    }]),
    ...(onAskAgent ? [{
      ...EDITOR_ACTIONS.askAgent,
      keywords: [...EDITOR_ACTIONS.askAgent.keywords],
      icon: RobotIcon,
      onSelect: onAskAgent,
    }] : []),
  ], [commandBus, onAskAgent, onExport, outlineOpen, pageSettingsOpen, selectedBlockIds]);

  useRegisterCommands('Editor', commands);
  return null;
}

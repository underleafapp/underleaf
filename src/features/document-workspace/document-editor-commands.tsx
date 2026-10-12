import { useMemo } from 'react';
import { useEditorSelector } from 'platejs/react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { useRegisterCommands, type Command } from '@/components/command-menu-context';
import { EDITOR_ACTIONS } from '@/editor/action-registry';
import type { useUnderleafEditor } from '@/editor/create-editor';
import type { CommandBus } from '@/features/commands/command-bus';

export function DocumentEditorCommands({
  editor,
  commandBus,
  showBlocksNav,
  hasPreview,
  hasAgent,
  showLeftPanel,
  onToggleBlocksNav,
  onToggleChatSidebar,
  onOpenPreview,
  onOpenBlocks,
  onToggleLeftPanel,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  commandBus: CommandBus;
  showBlocksNav: boolean;
  hasPreview: boolean;
  hasAgent: boolean;
  showLeftPanel?: boolean;
  onToggleBlocksNav: () => void;
  onToggleChatSidebar: () => void;
  onOpenPreview: () => void;
  onOpenBlocks?: () => void;
  onToggleLeftPanel?: () => void;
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
      disabled: selectedBlockIds.length === 0,
      onSelect: () => {
        commandBus.execute(EDITOR_ACTIONS.duplicateBlocks.id);
      },
    },
    {
      ...EDITOR_ACTIONS.moveBlockUp,
      keywords: [...EDITOR_ACTIONS.moveBlockUp.keywords],
      disabled: selectedBlockIds.length === 0,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.moveBlockUp.id); },
    },
    {
      ...EDITOR_ACTIONS.moveBlockDown,
      keywords: [...EDITOR_ACTIONS.moveBlockDown.keywords],
      disabled: selectedBlockIds.length === 0,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.moveBlockDown.id); },
    },
    {
      ...EDITOR_ACTIONS.focusEditor,
      keywords: [...EDITOR_ACTIONS.focusEditor.keywords],
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.focusEditor.id); },
    },
    {
      ...EDITOR_ACTIONS.showPdf,
      keywords: [...EDITOR_ACTIONS.showPdf.keywords],
      description: hasPreview ? 'Focus the PDF preview panel' : 'Add a PDF preview panel',
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.showPdf.id); },
    },
    ...(onOpenBlocks ? [{
      ...EDITOR_ACTIONS.showBlocksPanel,
      keywords: [...EDITOR_ACTIONS.showBlocksPanel.keywords],
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.showBlocksPanel.id); },
    }] : []),
    {
      ...EDITOR_ACTIONS.toggleBlocksOutline,
      keywords: [...EDITOR_ACTIONS.toggleBlocksOutline.keywords],
      description: `${showBlocksNav ? 'Hide' : 'Show'} document block navigation`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.toggleBlocksOutline.id); },
    },
    {
      ...EDITOR_ACTIONS.toggleChatSidebar,
      keywords: [...EDITOR_ACTIONS.toggleChatSidebar.keywords],
      description: `${hasAgent ? 'Hide' : 'Show'} the AI agent workspace panel`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.toggleChatSidebar.id); },
    },
    ...(onToggleLeftPanel ? [{
      ...EDITOR_ACTIONS.toggleLeftPanel,
      keywords: [...EDITOR_ACTIONS.toggleLeftPanel.keywords],
      description: `${showLeftPanel ? 'Hide' : 'Show'} the left workspace panel`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.toggleLeftPanel.id); },
    }] : []),
  ], [commandBus, editor, hasAgent, hasPreview, onOpenBlocks, onOpenPreview, onToggleLeftPanel, onToggleBlocksNav, onToggleChatSidebar, selectedBlockIds, showLeftPanel, showBlocksNav]);

  useRegisterCommands('Editor', commands);
  return null;
}

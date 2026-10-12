import { useEffect, useMemo, type Dispatch, type SetStateAction } from "react"
import type { PlateEditor } from "platejs/react"
import { BlockSelectionPlugin } from "@platejs/selection/react"
import { isDocumentEditingLocked, useDocumentStore } from "@/editor/document/store"
import type { UseDocumentAutosaveResult } from "@/editor/document/use-document-persistence"
import type { WorkspaceView } from "@/lib/editor-ui-store"
import { EDITOR_ACTIONS } from "@/editor/action-registry"
import { moveSelectedBlocks } from "@/components/editor/transforms"
import { createCommandBus, PLATFORM_COMMAND_IDS } from "@/features/commands/command-bus"
import { installKeyboardCommandAdapter, type KeyboardCommandBinding } from "@/features/commands/keyboard-adapter"
import { installMenuCommandAdapter } from "@/features/commands/menu-adapter"

interface EditorPlatformCommandsOptions {
  editor: PlateEditor
  saveNow: UseDocumentAutosaveResult["saveNow"]
  showWorkspaceView(view: WorkspaceView): void
  setExportOpen: Dispatch<SetStateAction<boolean>>
  setShowBlocksNav: Dispatch<SetStateAction<boolean>>
  toggleLeftPanel(): void
  toggleChatSidebar(): void
}

/** Register the same editing actions for keyboard shortcuts and desktop menus. */
export function useEditorPlatformCommands({ editor, saveNow, showWorkspaceView, setExportOpen, setShowBlocksNav, toggleLeftPanel, toggleChatSidebar }: EditorPlatformCommandsOptions) {
  const commandBus = useMemo(() => createCommandBus(), [])
  useEffect(() => {
    const isLocked = () => isDocumentEditingLocked(useDocumentStore.getState());
    const registrations = [
      commandBus.register({
        id: PLATFORM_COMMAND_IDS.save,
        execute: () => {
          if (!isLocked()) void saveNow({ manualSnapshot: true });
          return true;
        },
      }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.undo, execute: () => { if (!isLocked()) editor.undo(); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.redo, execute: () => { if (!isLocked()) editor.redo(); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.exportPdf, execute: () => { setExportOpen(true); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.togglePreview, execute: () => { showWorkspaceView('preview'); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.showAgent, execute: () => { showWorkspaceView('agent'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.focusEditor.id, execute: () => { editor.tf.focus(); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.showEditor.id, execute: () => { showWorkspaceView('editor'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.showBlocksPanel.id, execute: () => { showWorkspaceView('blocks'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.toggleBlocksOutline.id, execute: () => { setShowBlocksNav((current) => !current); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.toggleLeftPanel.id, execute: () => { toggleLeftPanel(); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.toggleChatSidebar.id, execute: () => { toggleChatSidebar(); return true; } }),
      commandBus.register({
        id: EDITOR_ACTIONS.duplicateBlocks.id,
        execute: () => {
          if (isLocked()) return true;
          const selection = editor.getApi(BlockSelectionPlugin).blockSelection;
          if (selection.getNodes({ sort: true }).length === 0) return false;
          editor.getTransforms(BlockSelectionPlugin).blockSelection.duplicate();
          editor.tf.focus();
          return true;
        },
      }),
      commandBus.register({ id: EDITOR_ACTIONS.moveBlockUp.id, execute: () => { if (!isLocked()) moveSelectedBlocks(editor, 'up'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.moveBlockDown.id, execute: () => { if (!isLocked()) moveSelectedBlocks(editor, 'down'); return true; } }),
      commandBus.register({
        id: 'editor.select-current-block',
        execute: () => {
          if (isLocked()) return true;
          const blockSelection = editor.getApi(BlockSelectionPlugin).blockSelection;
          if (blockSelection.getNodes({ sort: true }).length > 0 || !editor.selection) return false;
          const topLevelIndex = editor.selection.anchor.path[0];
          const activeNode = editor.children[topLevelIndex] as { id?: string } | undefined;
          if (!activeNode?.id) return false;
          blockSelection.set(activeNode.id);
          return true;
        },
      }),
      commandBus.register({
        id: 'editor.edit-selected-block',
        execute: () => {
          if (isLocked()) return true;
          const blockSelection = editor.getApi(BlockSelectionPlugin).blockSelection;
          const selectedNodes = blockSelection.getNodes({ sort: true });
          if (selectedNodes.length === 0) return false;
          const firstPath = selectedNodes[0][1];
          blockSelection.unselect();
          const startPoint = editor.api.start(firstPath);
          if (startPoint) editor.tf.select(startPoint);
          editor.tf.focus();
          return true;
        },
      }),
    ];
    return () => registrations.forEach((dispose) => dispose());
  }, [commandBus, editor, saveNow, showWorkspaceView, setExportOpen, setShowBlocksNav, toggleChatSidebar, toggleLeftPanel]);

  const keyboardBindings = useMemo<KeyboardCommandBinding[]>(() => [
    { id: PLATFORM_COMMAND_IDS.save, key: 's', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.toggleLeftPanel.id, key: '\\', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.showEditor.id, key: 'e', mod: true, alt: false, shift: true },
    { id: PLATFORM_COMMAND_IDS.togglePreview, key: 'p', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.showBlocksPanel.id, key: 'b', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.duplicateBlocks.id, key: 'd', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: false, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: false, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: true, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: true, alt: true, shift: true },
    { id: EDITOR_ACTIONS.toggleChatSidebar.id, key: 'j', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.toggleChatSidebar.id, key: 'a', mod: true, alt: false, shift: true },
  ], []);

  useEffect(() => installMenuCommandAdapter(commandBus), [commandBus]);
  useEffect(() => installKeyboardCommandAdapter({ bus: commandBus, bindings: keyboardBindings }), [commandBus, keyboardBindings]);

  return commandBus
}

import { useEffect, useMemo, type Dispatch, type SetStateAction } from "react"
import { KEYS } from "platejs"
import type { PlateEditor } from "platejs/react"
import { BlockSelectionPlugin } from "@platejs/selection/react"
import { isDocumentEditingLocked, useDocumentStore } from "@/editor/document/store"
import { toast } from "sonner"
import { desktopApp } from "@/lib/desktop-app"
import { errorText } from "@/lib/error-text"
import { currentMatches, useFindStore } from "@/features/find/find-store"
import { EDITOR_ACTIONS } from "@/editor/action-registry"
import { commitFocusedEditableField, isEditableField } from "@/components/ui/edit-in-place"
import { moveSelectedBlocks } from "@/components/editor/transforms"
import { createCommandBus, PLATFORM_COMMAND_IDS } from "@/features/commands/command-bus"
import { installKeyboardCommandAdapter, matchesKeyboardBinding, type KeyboardCommandBinding } from "@/features/commands/keyboard-adapter"

const SAVE_BINDING = { id: PLATFORM_COMMAND_IDS.save, key: 's', mod: true, alt: false, shift: false } satisfies KeyboardCommandBinding

interface EditorPlatformCommandsOptions {
  editor: PlateEditor
  saveNow: () => Promise<void>
  setExportOpen: Dispatch<SetStateAction<boolean>>
  setVersionHistoryOpen: Dispatch<SetStateAction<boolean>>
  setPageSettingsOpen?: Dispatch<SetStateAction<boolean>>
}

/** Register the same editing actions for keyboard shortcuts and desktop menus. */
export function useEditorPlatformCommands({ editor, saveNow, setExportOpen, setVersionHistoryOpen, setPageSettingsOpen }: EditorPlatformCommandsOptions) {
  const commandBus = useMemo(() => createCommandBus(), [])
  useEffect(() => {
    const isLocked = () => isDocumentEditingLocked(useDocumentStore.getState());
    const registrations = [
      commandBus.register({
        id: PLATFORM_COMMAND_IDS.save,
        execute: () => {
          // Edits save as you type; Save makes a version and says so, so the key never feels dead.
          if (isLocked() || !commitFocusedEditableField()) return true;
          // Slate reports the field's edit in a microtask. Wait for it to mark the document dirty.
          void Promise.resolve().then(saveNow).then(
            () => toast.success("All changes saved", { id: "manual-save", duration: 1500 }),
            (error) => toast.error("Couldn't save changes", { id: "manual-save", description: String(error) }),
          );
          return true;
        },
      }),
      commandBus.register({ id: 'editor.find', execute: () => { useFindStore.getState().show(false); return true; } }),
      commandBus.register({ id: 'editor.find-replace', execute: () => { if (isLocked()) return false; useFindStore.getState().show(true); return true; } }),
      commandBus.register({ id: 'editor.find-next', execute: () => stepFind(editor, 1) }),
      commandBus.register({ id: 'editor.find-previous', execute: () => stepFind(editor, -1) }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.undo, execute: () => { if (!isLocked()) editor.undo(); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.redo, execute: () => { if (!isLocked()) editor.redo(); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.exportPdf, execute: () => { setExportOpen(true); return true; } }),
      commandBus.register({
        id: PLATFORM_COMMAND_IDS.print,
        execute: () => {
          // Without the app's print dialog (the editor in a browser), Export has the PDF to print.
          if (!desktopApp()?.pdf?.print) { setExportOpen(true); return true; }
          toast.loading("Preparing to print…", { id: "print" });
          void import("@/editor/export/print/print-document")
            .then(({ printDocument }) => printDocument(editor.children))
            .then(() => toast.dismiss("print"), (error: unknown) => toast.error(errorText(error), { id: "print" }));
          return true;
        },
      }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.versionHistory, execute: () => { setVersionHistoryOpen(true); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.focusEditor.id, execute: () => { editor.tf.focus(); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.togglePageSettings.id, execute: () => { if (!setPageSettingsOpen) return false; setPageSettingsOpen((current) => !current); return true; } }),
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
  }, [commandBus, editor, saveNow, setExportOpen, setVersionHistoryOpen, setPageSettingsOpen]);

  // The desktop app's menus (File > Save, Format > Bold, ...) call these; see apps/desktop/src/menu.ts.
  useEffect(() => {
    const target = window as { underleafEditor?: { run(id: string): boolean; mark(key: string): boolean } };
    target.underleafEditor = {
      run: (id) => commandBus.execute(id),
      mark: (key) => {
        if (isDocumentEditingLocked(useDocumentStore.getState())) return false;
        const remove = key === KEYS.sub ? KEYS.sup : key === KEYS.sup ? KEYS.sub : undefined;
        editor.tf.toggleMark(key, remove ? { remove } : undefined);
        editor.tf.focus();
        return true;
      },
    };
    return () => { delete target.underleafEditor; };
  }, [commandBus, editor]);

  const keyboardBindings = useMemo<KeyboardCommandBinding[]>(() => [
    SAVE_BINDING,
    { id: 'editor.find', key: 'f', mod: true, alt: false, shift: false },
    { id: 'editor.find-replace', key: 'f', mod: true, alt: true, shift: false },
    { id: 'editor.find-next', key: 'g', mod: true, alt: false, shift: false },
    { id: 'editor.find-previous', key: 'g', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.duplicateBlocks.id, key: 'd', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: false, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: false, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: true, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: true, alt: true, shift: true },
  ], []);

  useEffect(() => installKeyboardCommandAdapter({ bus: commandBus, bindings: keyboardBindings, documentCommands: [PLATFORM_COMMAND_IDS.save, 'editor.find', 'editor.find-replace', 'editor.find-next', 'editor.find-previous'] }), [commandBus, keyboardBindings]);
  useEffect(() => {
    // In-place fields stop key events before they reach the parent editor.
    const saveFromField = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !isEditableField(event.target) || !matchesKeyboardBinding(event, SAVE_BINDING)) return;
      if (commandBus.execute(SAVE_BINDING.id, event)) event.preventDefault();
    };
    document.addEventListener('keydown', saveFromField, true);
    return () => document.removeEventListener('keydown', saveFromField, true);
  }, [commandBus]);
  useEffect(() => installDocumentUndoShortcut(commandBus), [commandBus]);
  // F6 between the window's regions; loaded after the editor is up.
  useEffect(() => {
    let uninstall: (() => void) | undefined
    let cancelled = false
    void import("./region-keys").then(({ installRegionKeys }) => {
      if (cancelled) return
      uninstall = installRegionKeys(() => {
        editor.meta._forceFocus = true;
        try {
          if (editor.selection) editor.tf.focus();
          else editor.tf.focus({ edge: 'start' });
        } finally {
          editor.meta._forceFocus = undefined;
        }
      })
    })
    return () => { cancelled = true; uninstall?.() }
  }, [editor]);

  return commandBus
}

/** Cmd+G and Cmd+Shift+G: the next or previous match while the find bar is open. */
function stepFind(editor: PlateEditor, direction: 1 | -1): boolean {
  const state = useFindStore.getState();
  if (!state.open) return false;
  state.step(direction, currentMatches(editor).length);
  return true;
}

/** Text fields keep their own Cmd+Z; everything else on the page undoes the document. */
function isTextEntry(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false
  if (target.closest("[data-slate-editor]")) return true
  if (target.closest("input, textarea, select, [role=dialog]")) return true
  return target instanceof HTMLElement && target.isContentEditable
}

/**
 * Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z (Ctrl+Y) undo the document when focus is
 * not in the editor: after a click on a button that removed the cover page,
 * a logo or a block, focus is on that button or on nothing, and the
 * keystroke would otherwise reach no editor at all (in the Mac app, the
 * menu's Undo then has nothing to undo). The editor handles its own.
 */
function installDocumentUndoShortcut(bus: ReturnType<typeof createCommandBus>): () => void {
  if (typeof document === "undefined") return () => undefined
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || !(event.metaKey || event.ctrlKey)) return
    const key = event.key.toLowerCase()
    const redo = (key === "z" && event.shiftKey) || (key === "y" && event.ctrlKey && !event.shiftKey)
    if (!redo && !(key === "z" && !event.shiftKey)) return
    if (isTextEntry(event.target)) return
    if (bus.execute(redo ? PLATFORM_COMMAND_IDS.redo : PLATFORM_COMMAND_IDS.undo, event)) event.preventDefault()
  }
  // In a field (Find, the document's name), Cmd+Z undoes the field's own typing. With nothing of its own left,
  // Chromium would go on to the page's shared undo list and change the document out of sight: stop there.
  const original = new WeakMap<Element, string>()
  const field = (target: EventTarget | null) =>
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : null
  const handleFocusIn = (event: FocusEvent) => {
    const input = field(event.target)
    if (input && !original.has(input)) original.set(input, input.value)
  }
  const handleFieldUndo = (event: KeyboardEvent) => {
    if (event.altKey || !(event.metaKey || event.ctrlKey)) return
    const key = event.key.toLowerCase()
    const redo = (key === "z" && event.shiftKey) || (key === "y" && event.ctrlKey && !event.shiftKey)
    if (redo || key !== "z") return
    const input = field(event.target)
    if (!input || input.closest("[data-slate-editor]")) return
    if (input.value === (original.get(input) ?? input.value)) event.preventDefault()
  }
  document.addEventListener("keydown", handleKeyDown)
  document.addEventListener("focusin", handleFocusIn, true)
  document.addEventListener("keydown", handleFieldUndo, true)
  return () => {
    document.removeEventListener("keydown", handleKeyDown)
    document.removeEventListener("focusin", handleFocusIn, true)
    document.removeEventListener("keydown", handleFieldUndo, true)
  }
}

import type { PlateEditor } from 'platejs/react';

import { useDocumentStore } from '@/editor/document/store';

import type { BlockNode, UndoOp } from './turn-changes';

/** How the agent panel's store reaches the open document (the store lives outside the editor). */
export interface DocumentBridge {
  read(): BlockNode[];
  apply(ops: readonly UndoOp[]): void;
  /** The title and settings, and a way to put them back. */
  readSettings?(): Record<string, unknown>;
  applySettings?(settings: Record<string, unknown>): void;
}

let bridge: DocumentBridge | undefined;

export function setDocumentBridge(next: DocumentBridge | undefined): void { bridge = next; }
export function getDocumentBridge(): DocumentBridge | undefined { return bridge; }

/** A bridge over a Plate editor. Undo steps go through the editor, so the person can undo the undo. */
export function editorBridge(editor: PlateEditor): DocumentBridge {
  const indexOf = (id: string) => editor.children.findIndex((node) => (node as BlockNode).id === id);
  return {
    read: () => editor.children as BlockNode[],
    readSettings: () => {
      const { title, publishing, variables } = useDocumentStore.getState();
      return { title, publishing, variables };
    },
    applySettings(settings) {
      const store = useDocumentStore.getState();
      if (typeof settings.title === 'string') store.setTitle(settings.title);
      if (settings.publishing && typeof settings.publishing === 'object') store.setPublishing(settings.publishing as never);
      if (Array.isArray(settings.variables)) store.setVariables(settings.variables as never);
    },
    apply(ops) {
      editor.tf.withoutNormalizing(() => {
        for (const op of ops) {
          if (op.type === 'insert') {
            const anchor = op.afterId ? indexOf(op.afterId) : -1;
            const at = anchor >= 0 ? anchor + 1 : Math.min(op.index, editor.children.length);
            editor.tf.insertNodes(op.node as never, { at: [at], select: false });
            continue;
          }
          const at = indexOf(op.id);
          if (at < 0) continue;
          if (op.type === 'move') {
            if (at !== op.index) editor.tf.moveNodes({ at: [at], to: [Math.min(op.index, editor.children.length - 1)] });
            continue;
          }
          editor.tf.removeNodes({ at: [at] });
          if (op.type === 'replace') editor.tf.insertNodes(op.node as never, { at: [at], select: false });
        }
      });
    },
  };
}

const QUIET_MS = 350;
const POLL_MS = 100;
const MAX_WAIT_MS = 2500;

/**
 * The document once the agent's last write has reached the page (it arrives
 * through the file watcher a moment after the run ends): read again until it
 * has been still for a short while.
 */
export async function settledDocument(): Promise<BlockNode[] | undefined> {
  if (!bridge) return undefined;
  const started = Date.now();
  let last = bridge.read();
  let stillSince = Date.now();
  while (Date.now() - started < MAX_WAIT_MS && Date.now() - stillSince < QUIET_MS) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    const now = bridge?.read();
    if (!now) return undefined;
    if (now !== last) { last = now; stillSince = Date.now(); }
  }
  return last;
}

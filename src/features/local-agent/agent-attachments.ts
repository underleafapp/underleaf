import { create } from 'zustand';
import { LOCAL_AGENT_ATTACHMENTS_MAX } from '@underleaf/contracts/agent/local-agent';

import { desktopApp, type AgentAttachment } from '@/lib/desktop-app';
import { chatFilePath } from './chat-history';
import { useLocalAgentStore } from './local-agent-store';

/** Text pasted into the composer longer than this goes with the message as a file instead. */
export const PASTE_AS_FILE_CHARS = 6000;

/** A file waiting in the composer: saved beside the document as soon as it is added. */
export interface PendingAttachment {
  id: string;
  name: string;
  kind: 'image' | 'file';
  status: 'saving' | 'ready' | 'failed';
  /** An object URL to show an image before it is sent. */
  preview?: string;
  saved?: AgentAttachment;
  error?: string;
}

interface AttachmentsState {
  sessionId?: string;
  items: PendingAttachment[];
  add(sessionId: string, files: readonly File[]): Promise<void>;
  addSaved(sessionId: string, saved: readonly AgentAttachment[]): void;
  remove(id: string): void;
  /** The files to send with the message; empties the shelf. */
  take(): AgentAttachment[];
}

let counter = 0;
const isImage = (file: File) => file.type.startsWith('image/');
const release = (items: readonly PendingAttachment[]) => items.forEach((item) => item.preview && URL.revokeObjectURL(item.preview));

/** Items of another document are dropped when the composer moves to this one. */
function forSession(state: AttachmentsState, sessionId: string): PendingAttachment[] {
  if (state.sessionId === sessionId) return state.items;
  release(state.items);
  return [];
}

export const useAgentAttachments = create<AttachmentsState>((set, get) => ({
  items: [],
  async add(sessionId, files) {
    const attach = desktopApp()?.agents?.attach;
    const path = chatFilePath(sessionId);
    if (!attach || !path) return;
    const room = LOCAL_AGENT_ATTACHMENTS_MAX - forSession(get(), sessionId).length;
    const adding = files.slice(0, Math.max(0, room)).map((file): [PendingAttachment, File] => [{
      id: `a${++counter}`,
      name: file.name || (isImage(file) ? 'Pasted image' : 'Pasted file'),
      kind: isImage(file) ? 'image' : 'file',
      status: 'saving',
      ...(isImage(file) ? { preview: URL.createObjectURL(file) } : {}),
    }, file]);
    set((state) => ({ sessionId, items: [...forSession(state, sessionId), ...adding.map(([item]) => item)] }));
    await Promise.all(adding.map(async ([item, file]) => {
      let update: Partial<PendingAttachment>;
      try {
        const saved = await attach(path, file.name, file.type, await file.arrayBuffer());
        update = { status: 'ready', saved, name: saved.name };
      } catch (error) {
        update = { status: 'failed', error: typeof error === 'string' ? error : error instanceof Error ? error.message : 'It could not be attached.' };
      }
      set((state) => ({ items: state.items.map((candidate) => candidate.id === item.id ? { ...candidate, ...update } : candidate) }));
    }));
  },
  addSaved(sessionId, saved) {
    const items = saved.map((file): PendingAttachment => ({ id: `a${++counter}`, name: file.name, kind: file.kind, status: 'ready', saved: file }));
    set((state) => ({ sessionId, items: [...forSession(state, sessionId), ...items].slice(0, LOCAL_AGENT_ATTACHMENTS_MAX) }));
  },
  remove(id) {
    const gone = get().items.filter((item) => item.id === id);
    release(gone);
    set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
  },
  take() {
    const { items } = get();
    const ready = items.flatMap((item) => item.status === 'ready' && item.saved ? [item.saved] : []);
    release(items);
    set({ items: [] });
    return ready;
  },
}));

/** What the composer shows for one session. */
export function useSessionAttachments(sessionId: string | undefined): PendingAttachment[] {
  return useAgentAttachments((state) => (sessionId && state.sessionId === sessionId ? state.items : EMPTY));
}
const EMPTY: PendingAttachment[] = [];

/** The system's Open panel for files to attach. */
export async function pickAttachments(sessionId: string): Promise<void> {
  const app = desktopApp()?.agents;
  const path = chatFilePath(sessionId);
  if (!app?.pickFiles || !path) return;
  const saved = await app.pickFiles(path);
  if (saved.length > 0) useAgentAttachments.getState().addSaved(sessionId, saved);
}

/** The system's Open panel for a folder the agent should use as the document's sources. */
export async function pickSourceFolder(): Promise<void> {
  const folder = await desktopApp()?.agents?.pickFolder?.();
  if (folder) useLocalAgentStore.getState().addSource(folder);
}

/** Pasted text too long to read as a message: it goes with the message as a text file. */
export function pastedTextFile(text: string): File {
  const lines = text.trim().split('\n', 1)[0]?.slice(0, 40).replace(/[^\p{L}\p{N} _-]+/gu, '').trim();
  return new File([text], `${lines || 'Pasted text'}.txt`, { type: 'text/plain' });
}

/**
 * Files and folders dropped on the composer: files are attached, folders become the document's sources
 * (the app knows where a dropped folder is on disk).
 */
export function takeDrop(sessionId: string, data: DataTransfer): boolean {
  const pathOf = desktopApp()?.agents?.pathOf;
  const files: File[] = [];
  let used = false;
  for (const item of Array.from(data.items)) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile();
    if (!file) continue;
    used = true;
    const folder = item.webkitGetAsEntry?.()?.isDirectory;
    if (folder) {
      const path = pathOf?.(file);
      if (path) useLocalAgentStore.getState().addSource(path);
    } else {
      files.push(file);
    }
  }
  if (files.length > 0) void useAgentAttachments.getState().add(sessionId, files);
  return used;
}

/** A folder's last name, for its chip. */
export function folderName(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || path;
}

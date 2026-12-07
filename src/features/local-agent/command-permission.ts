import { create } from 'zustand';

import { desktopApp } from '@/lib/desktop-app';

const KEY = 'underleaf:agent-commands';

/** Whether an agent may run commands: the person approves each one, or it runs them without asking. */
export type CommandMode = 'ask' | 'turbo';

export interface CommandRequest {
  id: string;
  /** The editor session (`file:<path>`) of the run that wants to run it. */
  session: string;
  command: string;
  cwd?: string;
}

function storedMode(): CommandMode {
  try {
    return localStorage.getItem(KEY) === 'turbo' ? 'turbo' : 'ask';
  } catch {
    return 'ask';
  }
}

interface CommandPermissionState {
  mode: CommandMode;
  requests: CommandRequest[];
  setMode(mode: CommandMode): void;
  add(request: CommandRequest): void;
  remove(id: string): void;
}

export const useCommandPermission = create<CommandPermissionState>((set) => ({
  mode: storedMode(),
  requests: [],
  setMode(mode) {
    try { localStorage.setItem(KEY, mode); } catch { /* the choice lasts until the window closes */ }
    // Switching to Turbo lets what is waiting through; the person chose that.
    set({ mode });
  },
  add: (request) => set((state) => (state.requests.some((r) => r.id === request.id) ? state : { requests: [...state.requests, request] })),
  remove: (id) => set((state) => ({ requests: state.requests.filter((r) => r.id !== id) })),
}));

/** The mode a new run starts with. */
export function currentCommandMode(): CommandMode {
  return useCommandPermission.getState().mode;
}

/** Answers a request: allow runs the command, otherwise the agent is told the person refused. */
export function answerCommand(id: string, allow: boolean): void {
  useCommandPermission.getState().remove(id);
  void desktopApp()?.agents?.approve?.(id, allow).catch(() => {});
}

let listening = false;

/** Starts listening for commands the assistant wants to run; once, for the life of the window, so a question is kept while the Agent tab is closed. */
export function listenForCommandRequests(): void {
  const agents = desktopApp()?.agents;
  if (listening || !agents?.onApproval) return;
  listening = true;
  const { add, remove } = useCommandPermission.getState();
  agents.onApproval((event) => {
    if (event.type === 'ask') add({ id: event.id, session: event.session, command: event.command, ...(event.cwd ? { cwd: event.cwd } : {}) });
    else remove(event.id);
  });
}

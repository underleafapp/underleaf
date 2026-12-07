import type { LocalAgentEvent, LocalAgentInfo, LocalAgentRunRequest, LocalAgentSetupEvent, LocalAgentSetupRequest } from '@underleaf/contracts/agent/local-agent';

import { apiRequest } from '@/lib/api-client';
import { desktopApp } from '@/lib/desktop-app';
import { currentCommandMode, listenForCommandRequests } from './command-permission';

/** The agents the local editor can start, served by `underleaf open` on this computer. */
export function listLocalAgents(signal?: AbortSignal): Promise<{ enabled: boolean; agents: LocalAgentInfo[] }> {
  const app = desktopApp()?.agents;
  if (app) return app.list();
  return apiRequest('/api/local-agent', { relative: true, ...(signal ? { signal } : {}) });
}

/**
 * Run one turn and report its events as they arrive. Resolves when the run
 * ends; aborting the signal stops the agent on the server too.
 */
export function runLocalAgent(request: LocalAgentRunRequest, onEvent: (event: LocalAgentEvent) => void, signal: AbortSignal): Promise<void> {
  const app = desktopApp()?.agents;
  if (app) listenForCommandRequests();
  if (app) return runInApp(() => app.run({ ...request, commands: currentCommandMode() }, onEvent), () => app.cancel(request.sessionId), signal);
  return streamEvents('/api/local-agent/runs', request, onEvent, signal);
}

/**
 * Install an agent's command-line tool or sign in to it on this computer, and
 * report what the installer prints. Aborting the signal stops it.
 */
export function setupLocalAgent(request: LocalAgentSetupRequest, onEvent: (event: LocalAgentSetupEvent) => void, signal: AbortSignal): Promise<void> {
  const app = desktopApp()?.agents;
  if (app) return runInApp(() => app.setup(request.agent, request.action === 'login', onEvent), () => app.cancelSetup(request.agent), signal);
  return streamEvents('/api/local-agent/setup', request, onEvent, signal);
}

/** Runs a streaming command of the app; aborting the signal asks the app to stop it. */
function runInApp(start: () => Promise<void>, stop: () => Promise<void>, signal: AbortSignal): Promise<void> {
  const onAbort = () => { void stop().catch(() => {}); };
  if (signal.aborted) onAbort();
  signal.addEventListener('abort', onAbort, { once: true });
  return start().finally(() => signal.removeEventListener('abort', onAbort));
}

async function streamEvents<T extends { type: string }>(path: string, request: unknown, onEvent: (event: T) => void, signal: AbortSignal): Promise<void> {
  const body = await apiRequest<ReadableStream<Uint8Array>>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    relative: true,
    responseType: 'stream',
    signal,
  });
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const lines = createLineSplitter();
  for (;;) {
    const { done, value } = await reader.read();
    for (const line of done ? lines.end() : lines.push(decoder.decode(value, { stream: true }))) {
      const event = parseEvent<T>(line);
      if (event) onEvent(event);
    }
    if (done) return;
  }
}

/** Splits streamed text into complete lines, holding a partial last line until the rest arrives. */
export function createLineSplitter() {
  let pending = '';
  return {
    push(chunk: string): string[] {
      const parts = (pending + chunk).split('\n');
      pending = parts.pop() ?? '';
      return parts.filter((line) => line.trim());
    },
    end(): string[] {
      const rest = pending.trim();
      pending = '';
      return rest ? [rest] : [];
    },
  };
}

function parseEvent<T extends { type: string }>(line: string): T | undefined {
  try {
    const value = JSON.parse(line) as { type?: unknown };
    return typeof value?.type === 'string' ? value as T : undefined;
  } catch {
    return undefined;
  }
}

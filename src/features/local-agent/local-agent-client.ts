import type { LocalAgentEvent, LocalAgentInfo, LocalAgentRunRequest } from '@underleaf/contracts/agent/local-agent';

import { apiRequest } from '@/lib/api-client';

/** The agents the local editor can start, served by `underleaf open` on this computer. */
export function listLocalAgents(signal?: AbortSignal): Promise<{ enabled: boolean; agents: LocalAgentInfo[] }> {
  return apiRequest('/api/local-agent', { relative: true, ...(signal ? { signal } : {}) });
}

/**
 * Run one turn and report its events as they arrive. Resolves when the run
 * ends; aborting the signal stops the agent on the server too.
 */
export async function runLocalAgent(request: LocalAgentRunRequest, onEvent: (event: LocalAgentEvent) => void, signal: AbortSignal): Promise<void> {
  const body = await apiRequest<ReadableStream<Uint8Array>>('/api/local-agent/runs', {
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
      const event = parseEvent(line);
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

function parseEvent(line: string): LocalAgentEvent | undefined {
  try {
    const value = JSON.parse(line) as { type?: unknown };
    return typeof value?.type === 'string' ? value as LocalAgentEvent : undefined;
  } catch {
    return undefined;
  }
}

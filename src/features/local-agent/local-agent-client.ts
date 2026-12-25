import type { LocalAgentEvent, LocalAgentInfo, LocalAgentRunRequest, LocalAgentSetupEvent, LocalAgentSetupRequest } from '@underleaf/contracts/agent/local-agent';

import { desktopApp } from '@/lib/desktop-app';
import { currentCommandMode, listenForCommandRequests } from './command-permission';

function appAgents() {
  const agents = desktopApp()?.agents;
  if (!agents) throw new Error('Agents run in the Underleaf app.');
  return agents;
}

/** The agents the app can start on this computer. */
export async function listLocalAgents(): Promise<{ enabled: boolean; agents: LocalAgentInfo[] }> {
  return appAgents().list();
}

/**
 * Run one turn and report its events as they arrive. Resolves when the run
 * ends; aborting the signal stops the agent too.
 */
export async function runLocalAgent(request: LocalAgentRunRequest, onEvent: (event: LocalAgentEvent) => void, signal: AbortSignal): Promise<void> {
  const app = appAgents();
  listenForCommandRequests();
  return runInApp(() => app.run({ ...request, commands: currentCommandMode() }, onEvent), () => app.cancel(request.sessionId), signal);
}

/**
 * Install an agent's command-line tool or sign in to it on this computer, and
 * report what the installer prints. Aborting the signal stops it.
 */
export async function setupLocalAgent(request: LocalAgentSetupRequest, onEvent: (event: LocalAgentSetupEvent) => void, signal: AbortSignal): Promise<void> {
  const app = appAgents();
  return runInApp(() => app.setup(request.agent, request.action === 'login', onEvent), () => app.cancelSetup(request.agent), signal);
}

/** Runs a streaming command of the app; aborting the signal asks the app to stop it. */
function runInApp(start: () => Promise<void>, stop: () => Promise<void>, signal: AbortSignal): Promise<void> {
  const onAbort = () => { void stop().catch(() => {}); };
  if (signal.aborted) onAbort();
  signal.addEventListener('abort', onAbort, { once: true });
  return start().finally(() => signal.removeEventListener('abort', onAbort));
}

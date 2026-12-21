import { useCallback, useContext, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { desktopApp, type LaunchDraft } from '@/lib/desktop-app';
import { desktopSessionId } from '@/features/desktop-editor/desktop-session';
import { AskAgentContext } from './ask-agent-context';
import { useAgentAttachments } from './agent-attachments';
import { useEnabledAgents, usableAgents } from './enabled-agents';
import { listLocalAgents } from './local-agent-client';
import { useLocalAgentStore } from './local-agent-store';

/** Only explicit submissions from this window and a one-shot request from the launcher run here. */
export function useEditorRequests(path: string) {
  const show = useContext(AskAgentContext);
  const sessionId = desktopSessionId(path);
  const start = useCallback(async ({ prompt, attachments }: LaunchDraft, threadId?: string) => {
    if (!show) return;
    const store = useLocalAgentStore.getState();
    await store.openSession(sessionId);
    const result = await listLocalAgents().catch(() => null);
    const agents = usableAgents(result?.agents, useEnabledAgents.getState().off);
    const current = useLocalAgentStore.getState();
    if (current.liveSessionId !== sessionId) return;
    const offered = agents.some(a => a.id === current.agent);
    if (!result?.enabled || !agents.length || (!offered && (current.running || current.turns.length))) {
      if (attachments.length) useAgentAttachments.getState().addSaved(sessionId, attachments);
      show(threadId ? undefined : prompt);
      toast.info(threadId ? 'Comment saved. Set up an agent, then ask @Chipi in a reply.' : 'Choose an available agent to send your draft.');
      return;
    }
    if (!offered) current.setAgent(agents[0]!.id);
    show();
    void current.send({ sessionId, prompt, attachments, ...(threadId ? { threadId } : {}) });
  }, [sessionId, show]);

  const taken = useRef(false);
  useEffect(() => {
    if (!show || taken.current) return;
    taken.current = true;
    void desktopApp()?.takeDraft?.().then(draft => draft && start(draft)).catch(error => toast.error(String(error)));
  }, [show, start]);

  return show ? start : undefined;
}

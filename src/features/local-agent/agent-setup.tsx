import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleNotchIcon } from '@underleaf/document-export/product-icons';
import { LOCAL_AGENT_IDS, LOCAL_AGENT_NAMES, type LocalAgentId, type LocalAgentInfo } from '@underleaf/contracts/agent/local-agent';

import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

import { isEnabled, useEnabledAgents } from './enabled-agents';

import { listLocalAgents, setupLocalAgent } from './local-agent-client';

export type Phase = 'installing' | 'signing-in';
export interface Work { phase: Phase; link?: string; note?: string }

export const BLURBS: Readonly<Record<LocalAgentId, string>> = {
  claude: 'Anthropic',
  codex: 'OpenAI',
  antigravity: 'Google',
  opencode: 'Many providers, some free',
};

/** What an agent needs next: install it, sign in to it, or nothing. */
export function nextStep(agent: LocalAgentInfo | undefined): 'install' | 'sign-in' | 'ready' | 'unknown' {
  if (!agent) return 'unknown';
  if (!agent.available) return 'install';
  return agent.signedIn === false ? 'sign-in' : 'ready';
}

/** The assistants on this computer and what each needs next, with Install and Sign in runs and their progress. */
export function useAgentSetup() {
  const [agents, setAgents] = useState<LocalAgentInfo[] | undefined>();
  const [work, setWork] = useState<Partial<Record<LocalAgentId, Work>>>({});
  const [errors, setErrors] = useState<Partial<Record<LocalAgentId, string>>>({});
  const off = useEnabledAgents((state) => state.off);
  const setEnabled = useEnabledAgents((state) => state.setEnabled);
  const controllers = useRef(new Map<LocalAgentId, AbortController>());

  const refresh = useCallback(async () => {
    try { setAgents((await listLocalAgents()).agents); } catch { setAgents((current) => current ?? []); }
  }, []);

  useEffect(() => {
    void refresh();
    const running = controllers.current;
    return () => { for (const controller of running.values()) controller.abort(); };
  }, [refresh]);

  const patch = (id: LocalAgentId, value: Work | undefined) => setWork((current) => ({ ...current, [id]: value }));

  const run = async (id: LocalAgentId, action: 'install' | 'login'): Promise<boolean> => {
    const controller = new AbortController();
    controllers.current.set(id, controller);
    patch(id, { phase: action === 'install' ? 'installing' : 'signing-in' });
    let failure: string | undefined = 'It did not finish.';
    try {
      await setupLocalAgent({ agent: id, action }, (event) => {
        if (event.type === 'link') setWork((current) => ({ ...current, [id]: { phase: 'signing-in', ...current[id], link: event.url } }));
        else if (event.type === 'log') setWork((current) => (current[id] ? { ...current, [id]: { ...current[id], note: event.text } } : current));
        else failure = event.ok ? undefined : event.error;
      }, controller.signal);
    } catch (error) {
      failure = controller.signal.aborted ? 'Cancelled.' : error instanceof Error ? error.message : 'It did not finish.';
    }
    controllers.current.delete(id);
    setErrors((current) => ({ ...current, [id]: failure }));
    return failure === undefined;
  };

  const start = async (id: LocalAgentId, step: 'install' | 'sign-in') => {
    setErrors((current) => ({ ...current, [id]: undefined }));
    let ok = true;
    if (step === 'install') {
      ok = await run(id, 'install');
      // A fresh install has never been signed in (OpenCode's own free models need no sign-in).
      if (ok && id !== 'opencode') ok = await run(id, 'login');
    } else {
      ok = await run(id, 'login');
    }
    patch(id, undefined);
    await refresh();
    return ok;
  };

  const cancel = (id: LocalAgentId) => controllers.current.get(id)?.abort();
  return { agents, work, errors, off, setEnabled, start, cancel, refresh };
}

/**
 * Claude, Codex, Antigravity and OpenCode, each with the one thing it needs next:
 * Install (the vendor's own installer, run by Underleaf) and then Sign in (the
 * agent's own browser sign-in, which follows an install by itself). Underleaf
 * never sees a credential.
 */
export function AgentSetupList({ onReadyChange }: { onReadyChange?: (ready: boolean) => void }) {
  const { agents, work, errors, off, setEnabled, start, cancel } = useAgentSetup();
  useEffect(() => {
    onReadyChange?.((agents ?? []).some((agent) => nextStep(agent) === 'ready' && isEnabled(off, agent.id)));
  }, [agents, off, onReadyChange]);

  return (
    <ul className="flex w-[420px] max-w-full flex-col gap-1.5 text-left" aria-label="AI assistants">
      {LOCAL_AGENT_IDS.map((id) => {
        const agent = agents?.find((candidate) => candidate.id === id);
        const step = nextStep(agent);
        const current = work[id];
        const error = errors[id];
        return (
          <li key={id} className="flex items-center gap-3 rounded-[10px] px-3 py-2 ring-1 ring-black/10 dark:ring-white/15">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.06] font-title text-sm">{LOCAL_AGENT_NAMES[id][0]}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-ui font-semibold leading-tight">{LOCAL_AGENT_NAMES[id]} <span className="font-normal text-muted-foreground">· {BLURBS[id]}</span></span>
              <span className={cn('mt-0.5 block truncate text-xs leading-tight', error ? 'text-destructive' : 'text-muted-foreground')} aria-live="polite">
                {error ?? statusLine(step, current, agents === undefined, agent?.signedIn)}
              </span>
            </span>
            {current?.phase === 'signing-in' && current.link ? (
              <a href={current.link} target="_blank" rel="noopener noreferrer" className="shrink-0 cursor-default text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">Open page</a>
            ) : null}
            {current ? (
              <button type="button" onClick={() => cancel(id)} className="shrink-0 cursor-default text-xs text-muted-foreground transition-colors hover:text-foreground">Cancel</button>
            ) : step === 'ready' ? null : step === 'install' || step === 'sign-in' ? (
              <button type="button" onClick={() => void start(id, step)} className="shrink-0 cursor-default rounded-md bg-foreground/[0.08] px-3.5 py-1 text-ui font-medium transition-colors hover:bg-foreground/[0.14] active:scale-95">
                {error ? 'Try again' : step === 'install' ? 'Install' : 'Sign in'}
              </button>
            ) : <CircleNotchIcon className="size-4 shrink-0 animate-spin text-muted-foreground" />}
            <Switch checked={isEnabled(off, id)} onCheckedChange={(on) => setEnabled(id, on)} aria-label={`Use ${LOCAL_AGENT_NAMES[id]}`} />
          </li>
        );
      })}
    </ul>
  );
}

export function statusLine(step: ReturnType<typeof nextStep>, work: Work | undefined, loading: boolean, signedIn: boolean | undefined): string {
  if (work?.phase === 'installing') return work.note ? `Installing… ${work.note}` : 'Installing…';
  if (work?.phase === 'signing-in') return 'Finish signing in in your browser…';
  if (loading) return 'Looking…';
  if (step === 'install') return 'Not on this computer yet';
  if (step === 'sign-in') return 'Installed. Needs you to sign in';
  return signedIn ? 'Installed and signed in' : 'Installed and ready';
}

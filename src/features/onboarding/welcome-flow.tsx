import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { cn } from '@/lib/utils';
import { useThemeStore } from '@/lib/theme-store';
import { hasWindowMaterial, useWindowLook, type WindowMaterial } from '@/lib/window-look';

import { AgentSetupList } from '@/features/local-agent/agent-setup';

import { Pip, type PipPose } from './pip-intro';

/** Whether the first-run welcome has been completed (or skipped). */
export const useWelcomeStore = create<{ done: boolean; finish: () => void }>()(
  persist((set) => ({ done: false, finish: () => set({ done: true }) }), {
    name: 'underleaf-welcome',
    partialize: ({ done }) => ({ done }),
  }),
);

type Step = 'hello' | 'theme' | 'window' | 'agents' | 'ready';
type Theme = 'light' | 'dark' | 'system';

const ease = [0.23, 1, 0.32, 1] as const;

/** A small drawn window, so each choice shows what it does. */
function Preview({ dark, material, split }: { dark?: boolean; material?: WindowMaterial; split?: boolean }) {
  const pane = (isDark: boolean, className?: string) => (
    <div className={cn('relative h-full flex-1 overflow-hidden', isDark ? 'bg-[#262626]' : 'bg-[#f3f3f3]', className)}>
      <div className={cn('absolute inset-x-3 bottom-0 top-4 rounded-t-[3px] shadow-sm', isDark ? 'bg-[#333]' : 'bg-white')}>
        <div className={cn('mx-2.5 mt-3 h-1 w-1/2 rounded-full', isDark ? 'bg-white/40' : 'bg-black/30')} />
        <div className={cn('mx-2.5 mt-1.5 h-0.5 rounded-full', isDark ? 'bg-white/15' : 'bg-black/10')} />
        <div className={cn('mx-2.5 mt-1 h-0.5 w-4/5 rounded-full', isDark ? 'bg-white/15' : 'bg-black/10')} />
        <div className="mx-2.5 mt-1 h-0.5 w-3/5 rounded-full bg-brand/50" />
      </div>
    </div>
  );
  if (material) {
    const translucent = material === 'translucent';
    return (
      <div className="relative h-full overflow-hidden rounded-[7px]" style={{ backgroundImage: 'linear-gradient(to bottom right, #7dd3fc, #c4b5fd, #fda4af)' }}>
        <div className={cn('absolute inset-2 flex overflow-hidden rounded-md shadow-md', translucent ? 'bg-background/55 backdrop-blur-md' : 'bg-[var(--desk)]')}>
          <div className={cn('w-1/3', translucent ? 'bg-transparent' : 'bg-[var(--desk)]')} />
          <div className="my-2 mr-2 flex-1 rounded-[3px] bg-background shadow-sm" />
        </div>
      </div>
    );
  }
  return <div className="flex h-full overflow-hidden rounded-[7px]">{split ? <>{pane(false)}{pane(true)}</> : pane(Boolean(dark))}</div>;
}

function Choice({ selected, label, hint, onSelect, children }: { selected: boolean; label: string; hint: string; onSelect(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className="group flex w-[176px] cursor-default flex-col gap-2 text-left outline-none"
    >
      <span className={cn('block h-[104px] rounded-[10px] p-[3px] ring-1 transition-[box-shadow] duration-150 group-focus-visible:ring-2', selected ? 'ring-2 ring-brand' : 'ring-black/10 group-hover:ring-black/25 dark:ring-white/15 dark:group-hover:ring-white/30')}>
        {children}
      </span>
      <span>
        <span className="block text-ui font-semibold leading-tight">{label}</span>
        <span className="mt-0.5 block text-xs leading-tight text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

const COPY: Record<Step, { title: string; line: string }> = {
  hello: { title: 'Hi, I’m Pip.', line: 'Welcome to Underleaf. Let’s set the place up the way you like it. It takes a minute.' },
  theme: { title: 'How should it look?', line: 'Light, dark, or whatever your computer is set to. You can change it any time.' },
  window: { title: 'Glass or solid?', line: 'Let the window pick up a little of your desktop, or keep the editor calm and opaque.' },
  agents: { title: 'Bring your own AI.', line: 'Underleaf works with Claude, Codex, Antigravity or OpenCode on this computer. Install and connect the ones you use, and switch off any you don’t want.' },
  ready: { title: 'All set.', line: 'Everything is in the menu if you change your mind. Shall we write something?' },
};

/**
 * First-run welcome in the launcher window: Pip grows up, introduces itself,
 * and asks for the look (theme) and the window material (translucent or
 * opaque). Choices apply live and persist (`theme-store`, `window-look`).
 * GUESSES: the steps, the copy, and that paper size, typeface and telemetry are
 * left out for now (there is no per-person default for them yet).
 */
export function WelcomeFlow({ onDone }: { onDone: (next: 'blank' | 'tour' | 'home') => void }) {
  const still = useReducedMotion();
  const material = hasWindowMaterial();
  const steps: Step[] = material ? ['hello', 'theme', 'window', 'agents', 'ready'] : ['hello', 'theme', 'agents', 'ready'];
  const [index, setIndex] = useState(0);
  const [pose, setPose] = useState<PipPose>('seed');
  const step = steps[index] ?? 'hello';
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const windowMaterial = useWindowLook((s) => s.material);
  const setMaterial = useWindowLook((s) => s.setMaterial);

  useEffect(() => {
    document.documentElement.classList.add('launcher-window');
    return () => document.documentElement.classList.remove('launcher-window');
  }, []);

  // The entrance: seed, sprout, unfurl, wave.
  useEffect(() => {
    if (still) { setPose('idle'); return; }
    const timers = [setTimeout(() => setPose('sprout'), 500), setTimeout(() => setPose('idle'), 1500), setTimeout(() => setPose('wave'), 2500), setTimeout(() => setPose('idle'), 3500)];
    return () => timers.forEach(clearTimeout);
  }, [still]);

  const last = index === steps.length - 1;
  const advance = () => { setIndex((i) => Math.min(i + 1, steps.length - 1)); };
  const copy = COPY[step];
  const lookAt = step === 'theme' ? 0 : step === 'window' ? 2 : 1;

  return (
    <main className="relative flex h-screen cursor-default select-none flex-col items-center overflow-hidden px-10 pb-7 pt-14 text-foreground">
      <div data-app-drag aria-hidden="true" className="fixed inset-x-0 top-0 z-10 h-12" />
      <Pip pose={last && index > 0 ? 'happy' : pose} look={lookAt} className={cn('shrink-0 transition-all', step === 'agents' ? 'h-[84px] w-[84px]' : 'h-[132px] w-[132px]')} />
      <div className="mt-3 flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto pb-2">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={still ? false : { opacity: 0, y: 10, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={still ? undefined : { opacity: 0, y: -8, filter: 'blur(4px)' }}
            transition={{ duration: 0.25, ease }}
            className="flex w-full flex-col items-center text-center"
          >
            <h1 className="font-title text-3xl leading-tight tracking-tight">{copy.title}</h1>
            <p className="mt-1.5 max-w-[420px] text-ui text-muted-foreground">{copy.line}</p>
            <div role="radiogroup" className={cn('mt-6 flex gap-4', step !== 'theme' && step !== 'window' && 'hidden')}>
              {step === 'theme' ? (
                <>
                  <Choice selected={theme === 'light'} label="Light" hint="Bright and paper-like" onSelect={() => setTheme('light')}><Preview /></Choice>
                  <Choice selected={theme === 'dark'} label="Dark" hint="Easy on the eyes" onSelect={() => setTheme('dark')}><Preview dark /></Choice>
                  <Choice selected={theme === 'system'} label="Automatic" hint="Follows your system" onSelect={() => setTheme('system')}><Preview split /></Choice>
                </>
              ) : null}
              {step === 'window' ? (
                <>
                  <Choice selected={windowMaterial === 'translucent'} label="Translucent" hint="Soft glass around the page" onSelect={() => setMaterial('translucent')}><Preview material="translucent" /></Choice>
                  <Choice selected={windowMaterial === 'opaque'} label="Opaque" hint="Solid and quiet" onSelect={() => setMaterial('opaque')}><Preview material="opaque" /></Choice>
                </>
              ) : null}
            </div>
            {step === 'agents' ? <div className="mt-5"><AgentSetupList /></div> : null}
            {step === 'ready' ? (
              <div className="mt-7 flex justify-center gap-2">
                <button type="button" onClick={() => onDone('tour')} className="cursor-default rounded-full bg-brand px-4 py-1.5 text-ui font-medium text-brand-foreground transition-transform active:scale-95">Take the tour with Pip</button>
                <button type="button" onClick={() => onDone('blank')} className="cursor-default rounded-full px-4 py-1.5 text-ui font-medium ring-1 ring-black/15 transition-colors hover:bg-foreground/[0.06] dark:ring-white/20">Start a blank document</button>
              </div>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="flex w-full items-center justify-between">
        <button type="button" onClick={() => onDone('home')} className="w-20 cursor-default text-left text-xs text-muted-foreground transition-colors hover:text-foreground">{last ? '' : 'Skip'}</button>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {steps.map((s, i) => <span key={s} className={cn('h-1.5 rounded-full transition-[width,background-color] duration-250', i === index ? 'w-4 bg-brand' : 'w-1.5 bg-foreground/20')} />)}
        </div>
        <div className="flex w-20 justify-end">
          {last ? null : (
            <button type="button" onClick={advance} className="cursor-default rounded-full bg-brand px-4 py-1.5 text-ui font-medium text-brand-foreground transition-transform active:scale-95">
              {index === 0 ? 'Begin' : 'Continue'}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}

export type { Theme };

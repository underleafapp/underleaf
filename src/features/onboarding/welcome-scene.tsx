import type { ReactNode } from 'react';

import { ChipiGlyph } from '@/features/chipi/chipi';
import { cn } from '@/lib/utils';

/**
 * The welcome flow's room: the window's own plain background (or its material),
 * with nothing drawn on it. Calm and native: no glows, patterns or drifting paper.
 */
export function WelcomeBackdrop() {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-desk material:bg-transparent" />;
}

/**
 * Chipi's line: a speech bubble with a tail toward the stage. The title shows
 * at once; the line under it is typed out, a few letters a frame.
 */
export function SpeechBubble({ title, line, tail = true, children }: { title: string; line: string; tail?: boolean; children?: ReactNode }) {
  return (
    <div className="relative rounded-xl bg-background px-5 py-4 ring-1 ring-line">
      {tail ? <span aria-hidden="true" className="absolute top-7 -left-[7px] size-3.5 rotate-45 rounded-[3px] bg-background ring-1 ring-line [clip-path:polygon(0_0,0_100%,100%_100%)]" /> : null}
      <h1 className="font-title text-2xl leading-tight">{title}</h1>
      <p className="mt-1.5 text-ui leading-relaxed text-muted-foreground">{line}</p>
      {children}
    </div>
  );
}

const LIGHT = { desk: '#f1f0ee', page: '#ffffff', ink: 'rgba(0,0,0,0.32)', faint: 'rgba(0,0,0,0.1)', panel: '#f7f6f4', chipi: '#1c1c1c', eye: '#ffffff' };
const DARK = { desk: '#1f1f1f', page: '#2c2c2c', ink: 'rgba(255,255,255,0.42)', faint: 'rgba(255,255,255,0.13)', panel: '#262626', chipi: '#ededed', eye: '#1c1c1c' };

/** A small drawn editor in one theme: the page, and the Agent panel with Chipi in it. */
function ThemePane({ dark }: { dark: boolean }) {
  const c = dark ? DARK : LIGHT;
  return (
    <div className="relative flex h-full flex-1 overflow-hidden" style={{ background: c.desk }}>
      <div className="relative mx-2.5 mt-3.5 flex-1 rounded-t-[3px] shadow-sm" style={{ background: c.page }}>
        <div className="mx-2 mt-2.5 h-1 w-1/2 rounded-full" style={{ background: c.ink }} />
        <div className="mx-2 mt-1.5 h-0.5 rounded-full" style={{ background: c.faint }} />
        <div className="mx-2 mt-1 h-0.5 w-4/5 rounded-full" style={{ background: c.faint }} />
        <div className="mx-2 mt-1 h-0.5 w-3/5 rounded-full bg-brand/60" />
      </div>
      <div className="flex w-[34%] flex-col items-center gap-1 pt-4" style={{ background: c.panel }}>
        <ChipiGlyph size={13} face={c.chipi} eye={c.eye} />
        <div className="h-0.5 w-3/5 rounded-full" style={{ background: c.faint }} />
      </div>
    </div>
  );
}

/** What each choice looks like: a theme, or both halves for Automatic. */
export function ChoicePreview({ theme }: { theme: 'light' | 'dark' | 'system' }) {
  return (
    <div className="flex h-full overflow-hidden rounded-[7px]">
      {theme === 'system' ? <><ThemePane dark={false} /><ThemePane dark /></> : <ThemePane dark={theme === 'dark'} />}
    </div>
  );
}

/** A small drawn editor with the side panel on one side and the outline on the other. */
export function SidebarPreview({ side }: { side: 'left' | 'right' }) {
  const panel = (
    <div className="flex w-[32%] flex-col gap-1 bg-fill-hover px-1.5 pt-2.5" key="panel">
      <div className="h-1 w-4/5 rounded-full bg-foreground/25" />
      <div className="h-0.5 w-3/5 rounded-full bg-foreground/12" />
      <div className="h-0.5 w-2/3 rounded-full bg-foreground/12" />
      <div className="h-0.5 w-1/2 rounded-full bg-foreground/12" />
    </div>
  );
  const outline = (
    <div className="flex w-[16%] flex-col gap-1 px-1 pt-4" key="outline">
      <div className="h-0.5 w-full rounded-full bg-foreground/20" />
      <div className="h-0.5 w-3/4 rounded-full bg-foreground/12" />
    </div>
  );
  const page = (
    <div className="mt-2.5 flex-1 rounded-t-[3px] bg-background px-1.5 pt-2 shadow-sm" key="page">
      <div className="h-1 w-1/2 rounded-full bg-foreground/35" />
      <div className="mt-1 h-0.5 rounded-full bg-foreground/12" />
      <div className="mt-1 h-0.5 w-4/5 rounded-full bg-foreground/12" />
    </div>
  );
  return (
    <div className="flex h-full overflow-hidden rounded-[7px] bg-desk">
      {side === 'left' ? [panel, page, outline] : [outline, page, panel]}
    </div>
  );
}

/** One option on a step: a drawing, a name and a hint. */
export function Choice({ id, selected, label, hint, onSelect, onHover, children }: {
  id: string;
  selected: boolean;
  label: string;
  hint: string;
  onSelect(): void;
  onHover(id: string | null): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      data-choice={id}
      onClick={onSelect}
      onPointerEnter={() => onHover(id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(id)}
      onBlur={() => onHover(null)}
      className="group flex min-w-0 flex-1 cursor-default flex-col gap-2 rounded-[12px] text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      <span className={cn(
        'block h-[92px] rounded-[10px] p-[3px] ring-1 transition-[box-shadow] duration-150 group-focus-visible:ring-2',
        selected ? 'ring-2 ring-brand' : 'ring-line-strong group-hover:ring-foreground/30',
      )}>
        {children}
      </span>
      <span>
        <span className="block text-ui font-medium leading-tight">{label}</span>
        <span className="mt-0.5 block text-xs leading-tight text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

/**
 * The last step's picture: the editor Chipi is about to move into, with the
 * page on the left and the Agent panel on the right. `slot` is where Chipi
 * lands (the same `layoutId` as on the stage, so it hops across).
 */
export function EditorPreview({ name, slot }: { name: string; slot: ReactNode }) {
  return (
    <div className="rounded-xl bg-desk ring-1 ring-line">
      <div className="flex h-6 items-center gap-1.5 border-b border-line px-2.5">
        {['#ff5f57', '#febc2e', '#28c840'].map((color) => <span key={color} className="size-2 rounded-full" style={{ background: color }} />)}
        <span className="ml-2 text-2xs text-ink-faint">My first document</span>
      </div>
      <div className="flex h-[196px]">
        <div className="flex flex-1 justify-center overflow-hidden pt-4">
          <div className="w-[64%] rounded-t-[3px] bg-background px-4 pt-4 shadow-page">
            <div className="h-1.5 w-1/2 rounded-full bg-foreground/45" />
            {[100, 92, 96, 70].map((w, i) => <div key={i} className="mt-2 h-1 rounded-full bg-foreground/10" style={{ width: `${w}%` }} />)}
            <div className="mt-3 h-1 w-2/5 rounded-full bg-foreground/30" />
            {[96, 88, 60].map((w, i) => <div key={i} className="mt-2 h-1 rounded-full bg-foreground/10" style={{ width: `${w}%` }} />)}
          </div>
        </div>
        <div className="relative z-10 flex w-[40%] flex-col rounded-br-xl border-l border-line bg-background/70 px-3 pt-2.5">
          <div className="flex gap-1">
            <span className="rounded-[4px] bg-fill-selected px-2 py-0.5 text-2xs font-medium">Agent</span>
            <span className="px-1.5 py-0.5 text-2xs text-ink-faint">Insert</span>
            <span className="px-1.5 py-0.5 text-2xs text-ink-faint">Document</span>
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-2 pb-2 text-center">
            {slot}
            <p className="font-title text-ui leading-tight">{name ? `What should we work on, ${name}?` : 'What should we work on?'}</p>
          </div>
          <div className="mb-2.5 h-7 truncate rounded-lg bg-background px-2 pt-1.5 text-2xs text-ink-faint ring-1 ring-line">Ask for an edit, a draft or a check…</div>
        </div>
      </div>
    </div>
  );
}

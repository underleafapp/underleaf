import { useCallback, useEffect, useRef, useState } from 'react';
import { Plate } from 'platejs/react';
import { IconContext, LinkIcon, SpinnerGapIcon } from '@phosphor-icons/react';
import type { Value } from 'platejs';

import { DocumentEditorCanvas } from '@/components/document-editor-canvas';
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit';
import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useUnderleafEditor } from '@/editor/create-editor';
import { resetDocumentStore, useDocumentStore } from '@/editor/document/store';
import { UNDERLEAF_DOCUMENT_SCHEMA } from '@/editor/document/schema';
import { HEADER_PX } from '@/components/progressive-fade';
import { fetchShare, type SharedDocument } from './share-api';

const ICONS = { weight: 'regular' } as const;

type Loaded =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; share: SharedDocument; content: Value };

/**
 * A shared document at underleaf.xyz/s/<id>: read-only, continuous (no pages), and readable on a phone. Anyone with
 * the link sees it without signing in. The document comes from people we do not know, so it is checked against the
 * document schema before it is shown, and the page runs under a script policy (packages/accounts/src/share-page.ts).
 */
export function SharedDocumentPage({ shareId }: { shareId: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });

  useEffect(() => {
    let cancelled = false;
    resetDocumentStore();
    void fetchShare(shareId)
      .then((share) => {
        if (cancelled) return;
        if (!share) { setLoaded({ state: 'missing' }); return; }
        const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(share.document);
        if (!parsed.success) { setLoaded({ state: 'failed', message: 'This shared document could not be read.' }); return; }
        const document = parsed.data;
        const store = useDocumentStore.getState();
        store.setDocumentIdentity(document.id, document.createdAt);
        useDocumentStore.setState({ title: share.title || document.title, publishing: document.publishing, variables: document.variables });
        store.markSaved();
        store.setIsLoaded(true);
        setLoaded({ state: 'ready', share, content: document.content as unknown as Value });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ state: 'failed', message: 'The shared document could not be loaded. Check your connection and try again.' });
      });
    return () => { cancelled = true; };
  }, [shareId]);

  useEffect(() => {
    if (loaded.state === 'ready') window.document.title = `${loaded.share.title || 'Untitled document'} · Underleaf`;
    if (loaded.state === 'missing') window.document.title = 'Link not found · Underleaf';
  }, [loaded]);

  if (loaded.state === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-desk text-sm text-muted-foreground">
        <SpinnerGapIcon className="mr-2 size-4 animate-spin text-primary" /> Loading document…
      </div>
    );
  }
  if (loaded.state !== 'ready') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-desk px-6 text-center">
        <p className="font-title text-lg text-foreground">{loaded.state === 'missing' ? 'This link doesn’t work' : 'Something went wrong'}</p>
        <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
          {loaded.state === 'missing' ? 'Whoever shared it may have turned the link off.' : loaded.message}
        </p>
        <a href="/" className={buttonVariants({ variant: 'secondary' })}>Go to Underleaf</a>
      </div>
    );
  }
  return <SharedDocumentView share={loaded.share} content={loaded.content} />;
}

function SharedDocumentView({ share, content }: { share: SharedDocument; content: Value }) {
  const editor = useUnderleafEditor({ value: content });
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const setScrollContainerRef = useCallback((node: HTMLDivElement | null) => { scrollContainerRef.current = node; }, []);
  const [copied, setCopied] = useState(false);
  const copyLink = () => {
    void navigator.clipboard?.writeText(share.url || window.location.href).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };
  const updated = formatUpdated(share.updatedAt);

  return (
    <IconContext.Provider value={ICONS}>
      <TooltipProvider>
        <PlateDndProvider>
          <div className="flex h-dvh flex-col overflow-clip bg-desk">
            <header
              className="absolute inset-x-0 top-0 z-40 flex items-center gap-3 bg-desk/80 px-3 backdrop-blur sm:px-4"
              style={{ height: HEADER_PX }}
            >
              <a href="/" className="flex shrink-0 items-center gap-2 rounded-md text-ui text-muted-foreground hover:text-foreground" aria-label="Underleaf home">
                <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-6" />
                <span className="hidden sm:inline">Underleaf</span>
              </a>
              <div className="min-w-0 flex-1 text-center">
                <h1 className="truncate font-title text-base text-foreground">{share.title || 'Untitled document'}</h1>
                <p className="truncate text-2xs text-muted-foreground">
                  {[share.ownerName ? `Shared by ${share.ownerName}` : 'Shared', updated && `updated ${updated}`].filter(Boolean).join(' · ')}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={copyLink} className="shrink-0" aria-label="Copy link">
                <LinkIcon className="size-4" />
                <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy link'}</span>
              </Button>
              <a href="/" className={cn(buttonVariants({ size: 'sm' }), 'hidden shrink-0 sm:inline-flex')}>Get Underleaf</a>
            </header>
            <main className="relative min-h-0 flex-1">
              <Plate editor={editor} readOnly>
                <DocumentEditorCanvas
                  editor={editor}
                  scrollContainerRef={scrollContainerRef}
                  setScrollContainerRef={setScrollContainerRef}
                  onEditorPaste={() => undefined}
                  readOnly
                  continuous
                  hideViewControls
                />
              </Plate>
            </main>
          </div>
        </PlateDndProvider>
      </TooltipProvider>
    </IconContext.Provider>
  );
}

/** "today", "yesterday" or a date in the reader's own format. */
export function formatUpdated(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

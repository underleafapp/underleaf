import { useCallback, useEffect, useState } from 'react';
import { CopyIcon, GoogleLogoIcon, ShareNetworkIcon, SpinnerGapIcon } from '@underleaf/document-export/product-icons';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useSettingsStore } from '@/features/settings/settings-store';
import { OPEN_SHARE_EVENT } from '@/features/share/open-share';
import { confirmTurnOff } from '@/features/share/shared-links';
import { desktopApp, type AccountStatus, type ShareStatus } from '@/lib/desktop-app';
import { errorText } from '@/lib/error-text';
import { cn } from '@/lib/utils';

type Busy = null | 'signing-in' | 'publishing' | 'removing';

/**
 * Share in the app's header: a read-only link to this document on underleaf.xyz that anyone can open, in the
 * continuous view, without signing in. Sharing needs an Underleaf account (Google sign-in in the browser); sharing
 * again publishes the document as it is now behind the same link. The engine does the work (share.rs).
 */
export function ShareButton({ documentPath, saveNow, className }: { documentPath: string; saveNow: () => Promise<void>; className?: string }) {
  const app = desktopApp();
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<AccountStatus | null>(null);
  const [share, setShare] = useState<ShareStatus | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [updatedNow, setUpdatedNow] = useState(false);

  const check = useCallback(() => {
    if (!app?.account || !app.share) return;
    setError(null);
    setUpdatedNow(false);
    void app.account.status().then(setAccount, (e: unknown) => setError(errorText(e)));
    void app.share.status(documentPath).then(setShare, () => setShare({ shared: false }));
  }, [app, documentPath]);
  useEffect(() => { if (open) check(); }, [open, check]);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SHARE_EVENT, show);
    return () => window.removeEventListener(OPEN_SHARE_EVENT, show);
  }, []);

  const copy = useCallback((url: string) => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  }, []);

  const run = async (kind: Exclude<Busy, null>, task: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
      // A sign-in the server has ended brings the sign-in button back.
      await app?.account?.status().then(setAccount, () => undefined);
    } finally {
      setBusy(null);
    }
  };

  if (!app?.account || !app.share) return null;
  const signIn = () => run('signing-in', async () => { setAccount(await app.account!.signIn()); });
  const publish = () => run('publishing', async () => {
    // The link shows what is in the file: what was just typed is written first.
    await saveNow();
    const result = await app.share!.publish(documentPath);
    setShare(result);
    setUpdatedNow(true);
    if (result.shared && !result.updated) copy(result.url);
  });
  const unpublish = async () => {
    const title = documentPath.split(/[\\/]/).pop()?.replace(/\.underleaf$/i, '') ?? 'this document';
    if (await confirmTurnOff(title)) await run('removing', async () => { setShare(await app.share!.unpublish(documentPath)); });
  };
  const signOut = () => run('removing', async () => { setAccount(await app.account!.signOut()); });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            title="Share a link to this document"
            aria-label="Share"
            aria-pressed={open}
            className={cn(className, 'lg:w-auto lg:gap-1.5 lg:px-2')}
          />
        }
      >
        <ShareNetworkIcon className="size-4" />
        <span className="hidden lg:inline">Share</span>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 space-y-3 text-ui">
        <div className="space-y-1">
          <p className="font-medium text-foreground">Share a link</p>
          <p className="text-muted-foreground">Anyone with the link can read this document on the web, as one continuous page. They can't edit it.</p>
        </div>

        {account === null && error ? (
          <Button variant="secondary" className="w-full" onClick={check}>Try again</Button>
        ) : account === null || (account.signedIn && share === null) ? (
          <p className="flex items-center gap-2 text-muted-foreground"><SpinnerGapIcon className="size-4 animate-spin" /> {account === null ? 'Checking your account…' : 'Looking for a link…'}</p>
        ) : !account.signedIn ? (
          <div className="space-y-2">
            <Button className="w-full" onClick={signIn} disabled={busy !== null}>
              {busy === 'signing-in' ? <SpinnerGapIcon className="size-4 animate-spin" /> : <GoogleLogoIcon className="size-4" />}
              {busy === 'signing-in' ? 'Finish signing in in your browser…' : 'Sign in with Google to share'}
            </Button>
            <p className="text-2xs text-muted-foreground">Only documents you share leave this computer.</p>
          </div>
        ) : share?.shared ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <input
                readOnly
                value={share.url}
                aria-label="Share link"
                onFocus={(event) => event.currentTarget.select()}
                className="h-8 min-w-0 flex-1 rounded-md border border-line bg-background px-2 text-ui text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button variant="secondary" size="sm" onClick={() => copy(share.url)}>
                <CopyIcon className="size-4" /> {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="text-2xs text-muted-foreground">
              {updatedNow ? 'The link shows the document as it is now.' : 'The link shows the document as it was when you last shared it.'}
            </p>
            <div className="flex gap-2">
              <Button size="sm" className="flex-1" onClick={publish} disabled={busy !== null}>
                {busy === 'publishing' && <SpinnerGapIcon className="size-4 animate-spin" />} Update link
              </Button>
              <Button size="sm" variant="ghost" onClick={unpublish} disabled={busy !== null}>
                {busy === 'removing' && <SpinnerGapIcon className="size-4 animate-spin" />} Turn off link
              </Button>
            </div>
          </div>
        ) : (
          <Button className="w-full" onClick={publish} disabled={busy !== null}>
            {busy === 'publishing' && <SpinnerGapIcon className="size-4 animate-spin" />} Create link
          </Button>
        )}

        {error && <p role="alert" className="text-destructive">{error}</p>}

        {account?.signedIn && (
          <button
            type="button"
            className="ui-focus block w-full rounded-sm text-left text-ui text-muted-foreground hover:text-foreground"
            onClick={() => { setOpen(false); useSettingsStore.getState().openSettings('account'); }}
          >
            All shared links…
          </button>
        )}

        {account?.signedIn && (
          <p className="flex items-center justify-between gap-2 border-t border-line pt-2 text-2xs text-muted-foreground">
            <span className="min-w-0 truncate">Signed in as {account.email}</span>
            <button type="button" className="shrink-0 hover:text-foreground" onClick={signOut} disabled={busy !== null}>Sign out</button>
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

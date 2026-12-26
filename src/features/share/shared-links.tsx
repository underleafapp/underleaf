import { useCallback, useEffect, useState } from "react"
import { CopyIcon, GoogleLogoIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { desktopApp, type AccountStatus, type SharedLink } from "@/lib/desktop-app"
import { errorText } from "@/lib/error-text"
import { confirmAction } from "@/lib/native-ui"
import { formatRelativeTime } from "@/lib/use-relative-time"

/** Asked before a link is turned off, the same from the Share popover, Settings and the home screen. */
export const confirmTurnOff = (title: string) => confirmAction({
  title: `Turn off the link to “${title}”?`,
  message: "The link stops working at once and the copy on the web is deleted. Your document stays on this computer.",
  confirm: "Turn Off",
  destructive: true,
})

/** The editor's address for a document file on this computer. */
export const fileAddress = (path: string) => new URL(`/live/${encodeURIComponent(`file:${path}`)}`, window.location.origin).href

/** Who is signed in, read again when the window comes back: another window may have signed in or out. */
export function useAccount() {
  const app = desktopApp()
  const [account, setAccount] = useState<AccountStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(() => {
    void app?.account?.status().then((next) => { setAccount(next); setError(null) }, (reason: unknown) => setError(errorText(reason)))
  }, [app])
  useEffect(() => {
    read()
    window.addEventListener("focus", read)
    return () => window.removeEventListener("focus", read)
  }, [read])
  return { account, setAccount, error, read }
}

/**
 * Every link the signed-in person has shared, with the document it came from when that is on this computer:
 * open it, copy the link or turn it off. `onSessionEnded` hears that the server no longer takes the sign-in.
 */
export function SharedLinks({ onSessionEnded }: { onSessionEnded(): void }) {
  const app = desktopApp()
  const [links, setLinks] = useState<SharedLink[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(() => {
    void app?.share?.list?.().then(
      ({ shares }) => { setLinks(shares); setListError(null) },
      (reason: unknown) => { setListError(errorText(reason)); onSessionEnded() },
    )
  }, [app, onSessionEnded])
  useEffect(() => {
    load()
    window.addEventListener("focus", load)
    return () => window.removeEventListener("focus", load)
  }, [load])

  const copy = (link: SharedLink) => {
    void navigator.clipboard?.writeText(link.url).then(() => {
      setCopied(link.id)
      window.setTimeout(() => setCopied((now) => now === link.id ? null : now), 1600)
    })
  }
  const open = (link: SharedLink) => {
    setError(null)
    void app?.openEditor?.(fileAddress(link.path!)).catch((reason: unknown) => setError(errorText(reason)))
  }
  const turnOff = async (link: SharedLink) => {
    if (!await confirmTurnOff(link.title)) return
    setBusy(link.id)
    setError(null)
    try {
      await app!.share!.turnOff!(link.id)
      setLinks((now) => now?.filter((other) => other.id !== link.id) ?? now)
    } catch (reason) {
      setError(errorText(reason))
      onSessionEnded()
    } finally {
      setBusy(null)
    }
  }

  if (listError) {
    return (
      <div className="py-1.5 text-ui">
        <p role="alert">{listError}</p>
        <Button size="sm" variant="outline" className="mt-2" onClick={load}>Try again</Button>
      </div>
    )
  }
  if (links === null) return <div className="flex justify-center py-4 text-muted-foreground"><Spinner size="sm" aria-label="Loading your links" /></div>
  if (links.length === 0) return <p className="py-1.5 text-ui text-muted-foreground">No links yet. Press Share in a document to make one.</p>
  return (
    <>
      {error ? <p role="alert" className="pb-1 text-xs text-destructive">{error}</p> : null}
      <ul aria-label="Shared links" className="divide-y divide-line">
        {links.map((link) => (
          <li key={link.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <a href={link.url} target="_blank" rel="noreferrer" title={link.url} className="ui-focus block truncate rounded-sm text-ui hover:underline">{link.title}</a>
              <p className="truncate text-xs text-muted-foreground" title={link.path}>Updated {formatRelativeTime(link.updatedAt)}</p>
            </div>
            {link.path && app?.openEditor ? <Button size="sm" variant="ghost" aria-label={`Open ${link.title}`} onClick={() => open(link)}>Open</Button> : null}
            <Button size="sm" variant="ghost" aria-label={`Copy the link to ${link.title}`} onClick={() => copy(link)}><CopyIcon className="size-4" />{copied === link.id ? "Copied" : "Copy"}</Button>
            <Button size="sm" variant="ghost" aria-label={`Turn off the link to ${link.title}`} disabled={busy !== null} onClick={() => void turnOff(link)}>{busy === link.id ? <Spinner size="sm" aria-hidden /> : null}Turn off</Button>
          </li>
        ))}
      </ul>
    </>
  )
}

/** The home screen's Shared view: the links, or how to get some. */
export function SharedView() {
  const app = desktopApp()
  const { account, setAccount, error, read } = useAccount()
  const [signingIn, setSigningIn] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)
  const signIn = async () => {
    setSigningIn(true)
    setSignInError(null)
    try { setAccount(await app!.account!.signIn()) }
    catch (reason) { setSignInError(errorText(reason)) }
    finally { setSigningIn(false) }
  }
  if (!account) {
    return error
      ? <div className="py-6 text-ui"><p role="alert">{error}</p><Button size="sm" variant="outline" className="mt-3" onClick={read}>Try again</Button></div>
      : <div className="flex justify-center py-16 text-muted-foreground"><Spinner size="md" aria-label="Checking your account" /></div>
  }
  if (!account.signedIn) {
    return (
      <div className="flex flex-col items-center gap-3 pt-14 text-center">
        <p className="font-medium">Sign in to see what you have shared</p>
        <p className="max-w-sm text-ui text-muted-foreground">Share in a document makes a link anyone can read. You only need an account for that.</p>
        <Button size="sm" variant="brand" disabled={signingIn} onClick={() => void signIn()}>
          {signingIn ? <Spinner size="sm" aria-hidden /> : <GoogleLogoIcon className="size-4" />}
          {signingIn ? "Finish in your browser…" : "Sign in with Google"}
        </Button>
        {signInError ? <p role="alert" className="text-ui text-destructive">{signInError}</p> : null}
      </div>
    )
  }
  return <div className="mx-auto max-w-2xl"><SharedLinks onSessionEnded={read} /></div>
}

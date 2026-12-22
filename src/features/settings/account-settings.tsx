import { useCallback, useEffect, useState } from "react"
import { CopyIcon, GoogleLogoIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { PanelSection, SettingRow } from "@/components/ui/inspector"
import { Spinner } from "@/components/ui/spinner"
import { desktopApp, type AccountStatus, type SharedLink } from "@/lib/desktop-app"
import { errorText } from "@/lib/error-text"
import { confirmAction } from "@/lib/native-ui"
import { formatRelativeTime } from "@/lib/use-relative-time"

/** Settings > Account: who is signed in, every link they have shared, and deleting the account. Only sharing needs one. */
export function AccountSettings() {
  const app = desktopApp()
  const [account, setAccount] = useState<AccountStatus | null>(null)
  const [links, setLinks] = useState<SharedLink[] | null>(null)
  const [linksError, setLinksError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const readAccount = useCallback(() => {
    setError(null)
    void app?.account?.status().then(setAccount, (reason: unknown) => setError(errorText(reason)))
  }, [app])
  const readLinks = useCallback(() => {
    setLinksError(null)
    void app?.share?.list?.().then(({ shares }) => setLinks(shares), (reason: unknown) => setLinksError(errorText(reason)))
  }, [app])
  useEffect(readAccount, [readAccount])
  const signedIn = account?.signedIn === true
  useEffect(() => { if (signedIn) readLinks(); else setLinks(null) }, [signedIn, readLinks])

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key)
    setError(null)
    try { await task() } catch (reason) { setError(errorText(reason)) } finally { setBusy(null) }
  }
  const copy = (link: SharedLink) => {
    void navigator.clipboard?.writeText(link.url).then(() => {
      setCopied(link.id)
      window.setTimeout(() => setCopied((now) => now === link.id ? null : now), 1600)
    })
  }
  const turnOff = async (link: SharedLink) => {
    if (!await confirmAction({ title: `Turn off the link to “${link.title}”?`, message: "The link stops working at once and the copy on the web is deleted. Your document stays on this computer.", confirm: "Turn Off", destructive: true })) return
    await run(link.id, async () => {
      await app!.share!.turnOff!(link.id)
      setLinks((now) => now?.filter((other) => other.id !== link.id) ?? now)
    })
  }
  const deleteAccount = async () => {
    if (!await confirmAction({ title: "Delete your Underleaf account?", message: "Every link you have shared stops working and the copies on the web are deleted. The documents on this computer stay. This can't be undone.", confirm: "Delete Account", destructive: true })) return
    await run("delete", async () => { setAccount(await app!.account!.delete!()) })
  }

  if (!account) {
    return error
      ? <div className="m-4 text-ui"><p role="alert">{error}</p><Button size="sm" variant="outline" className="mt-3" onClick={readAccount}>Try again</Button></div>
      : <div className="flex justify-center py-12 text-muted-foreground"><Spinner size="md" aria-label="Checking your account" /></div>
  }
  return (
    <>
      <PanelSection title="Account">
        {account.signedIn ? (
          <SettingRow title={account.name || account.email || "Signed in"} wide {...(account.name && account.email ? { hint: account.email } : {})}>
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run("sign-out", async () => { setAccount(await app!.account!.signOut()) })}>Sign out</Button>
          </SettingRow>
        ) : (
          <SettingRow title="Not signed in" wide hint="You only need an account to share a document with a link. Writing never needs one.">
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run("sign-in", async () => { setAccount(await app!.account!.signIn()) })}>
              {busy === "sign-in" ? <Spinner size="sm" aria-hidden /> : <GoogleLogoIcon className="size-4" />}
              {busy === "sign-in" ? "Finish in your browser…" : "Sign in with Google"}
            </Button>
          </SettingRow>
        )}
        {account.signedIn ? (
          <SettingRow title="Delete account" wide hint="Turns off every link and deletes the copies on the web. Documents on this computer stay.">
            <Button size="sm" variant="destructive" disabled={busy !== null} onClick={() => void deleteAccount()}>{busy === "delete" ? <Spinner size="sm" aria-hidden /> : null}Delete…</Button>
          </SettingRow>
        ) : null}
        {error ? <p role="alert" className="pb-1 text-xs text-destructive">{error}</p> : null}
      </PanelSection>
      {account.signedIn ? (
        <PanelSection title="Shared links">
          {linksError ? (
            <div className="py-1.5 text-ui">
              <p role="alert">{linksError}</p>
              <Button size="sm" variant="outline" className="mt-2" onClick={readLinks}>Try again</Button>
            </div>
          ) : links === null ? (
            <div className="flex justify-center py-4 text-muted-foreground"><Spinner size="sm" aria-label="Loading your links" /></div>
          ) : links.length === 0 ? (
            <p className="py-1.5 text-ui text-muted-foreground">No links yet. Press Share in a document to make one.</p>
          ) : (
            <ul aria-label="Shared links" className="divide-y divide-line">
              {links.map((link) => (
                <li key={link.id} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <a href={link.url} target="_blank" rel="noreferrer" title={link.path ?? link.url} className="ui-focus block truncate rounded-sm text-ui hover:underline">{link.title}</a>
                    <p className="truncate text-xs text-muted-foreground">Updated {formatRelativeTime(link.updatedAt)}</p>
                  </div>
                  <Button size="sm" variant="ghost" aria-label={`Copy the link to ${link.title}`} onClick={() => copy(link)}><CopyIcon className="size-4" />{copied === link.id ? "Copied" : "Copy"}</Button>
                  <Button size="sm" variant="ghost" aria-label={`Turn off the link to ${link.title}`} disabled={busy !== null} onClick={() => void turnOff(link)}>{busy === link.id ? <Spinner size="sm" aria-hidden /> : null}Turn off</Button>
                </li>
              ))}
            </ul>
          )}
        </PanelSection>
      ) : null}
    </>
  )
}

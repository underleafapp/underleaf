import { useState } from "react"
import { GoogleLogoIcon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { PanelSection, SettingRow } from "@/components/ui/inspector"
import { Spinner } from "@/components/ui/spinner"
import { SharedLinks, useAccount } from "@/features/share/shared-links"
import { desktopApp } from "@/lib/desktop-app"
import { errorText } from "@/lib/error-text"
import { confirmAction } from "@/lib/native-ui"

/** Settings > Account: who is signed in, every link they have shared, and deleting the account. Only sharing needs one. */
export function AccountSettings() {
  const app = desktopApp()
  const { account, setAccount, error: readError, read } = useAccount()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key)
    setError(null)
    try { await task() } catch (reason) { setError(errorText(reason)); read() } finally { setBusy(null) }
  }
  const deleteAccount = async () => {
    if (!await confirmAction({ title: "Delete your Underleaf account?", message: "Every link you have shared stops working and the copies on the web are deleted. The documents on this computer stay. This can't be undone.", confirm: "Delete Account", destructive: true })) return
    await run("delete", async () => { setAccount(await app!.account!.delete!()) })
  }

  if (!account) {
    return readError
      ? <div className="m-4 text-ui"><p role="alert">{readError}</p><Button size="sm" variant="outline" className="mt-3" onClick={read}>Try again</Button></div>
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
          <SharedLinks onSessionEnded={read} />
        </PanelSection>
      ) : null}
    </>
  )
}

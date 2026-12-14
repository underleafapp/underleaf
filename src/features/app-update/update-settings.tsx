import { Button } from "@/components/ui/button"
import { desktopApp } from "@/lib/desktop-app"
import { useAppIcon, appIconImage } from "@/lib/app-icon"

import { UpdateReadyCard } from "./update-button"
import { UpdateProgressBar } from "./update-progress"
import { useAppUpdate } from "./app-update-status"
import { checkForUpdates, downloadFraction, RELEASES_PAGE, updateLine } from "./use-app-update"

/**
 * Settings > About's head: the app, its version and where updating stands, as a system About pane
 * shows it: a progress bar while a version downloads, then what it brings and Restart Now.
 */
export function AboutUpdates({ version }: { version: string | undefined }) {
  const status = useAppUpdate()
  const [icon] = useAppIcon()
  const app = desktopApp()
  const busy = status?.state === "checking" || status?.state === "downloading" || status?.state === "verifying"
  return (
    <section aria-label="Underleaf and updates" className="rounded-lg bg-background/60 ring-1 ring-line">
      <div className="flex items-center gap-3 px-3 py-3">
        <img src={appIconImage(icon)} alt="" draggable={false} className="size-12 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-ui font-semibold">Underleaf</p>
          <p className="text-2xs text-muted-foreground">{version ? `Version ${version}` : app ? "Desktop app" : "In the browser"}</p>
        </div>
        {status && status.state !== "unavailable" && status.state !== "ready" ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={checkForUpdates}>{busy ? (status.state === "checking" ? "Checking…" : "Downloading…") : "Check for Updates"}</Button>
        ) : null}
      </div>
      {status ? (
        <div className="border-t border-line px-3 py-2.5">
          {status.state === "ready" ? (
            <div className="-mx-3 -my-2.5"><UpdateReadyCard status={status} showIcon={false} /></div>
          ) : (
            <>
              {status.state === "downloading" || status.state === "verifying" ? <UpdateProgressBar fraction={status.state === "verifying" ? null : downloadFraction(status)} className="mb-2" /> : null}
              <p className="text-2xs leading-snug text-muted-foreground" aria-live="polite">{updateLine(status)}</p>
              {status.state !== "downloading" && status.state !== "verifying" ? (
                <a href={`${RELEASES_PAGE}/tag/v${status.current}`} target="_blank" rel="noreferrer" className="mt-1 inline-block cursor-default text-2xs text-muted-foreground underline underline-offset-2 hover:text-foreground">What’s new in {status.current}</a>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  )
}

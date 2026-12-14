import { useEffect, useRef, useState, type ReactNode } from "react"
import { CaretRightIcon, CheckIcon, CopyIcon, DownloadSimpleIcon } from "@phosphor-icons/react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { AGENT_INSTALL_PROMPT, DOWNLOADS, INSTALL_COMMANDS, MAC_QUARANTINE_COMMAND, RELEASES_HREF } from "@/lib/install-commands"

/** The install dialog's frame: contained in the window, in the theme's own surface. */
export const INSTALL_DIALOG = "max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto rounded-[20px] bg-popover p-6 shadow-[0_0_0_1px_var(--border),0_24px_60px_rgb(0_0_0/0.18)] sm:max-w-[32rem] sm:p-7"

/** The landing page's install links point here; the dialog opens while the URL carries it. */
export const INSTALL_HASH = "#install"

function useCopy(text: string): [boolean, () => Promise<void>] {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }
  return [copied, copy]
}

/** A small button on a tray: the page's own surface, so it follows the theme. */
const CHIP = "inline-flex shrink-0 items-center gap-1.5 rounded-md bg-background px-2.5 text-xs font-medium text-foreground/75 shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/0.05)] transition-colors hover:text-foreground"

function CopyButton({ text, label, className }: { text: string; label: string; className?: string }) {
  const [copied, copy] = useCopy(text)
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copied" : label}
      className={cn(CHIP, "h-8", className)}
    >
      {copied ? <CheckIcon className="size-3.5 text-[#2f8f5b]" weight="bold" /> : <CopyIcon className="size-3.5" />}
      {copied ? "Copied" : "Copy"}
    </button>
  )
}

/** The soft tray every step sits in, as on the landing page's cards; theme tokens, so it reads in dark mode too. */
const TRAY = "rounded-[14px] bg-muted"

function Step({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** The downloads by system: "macOS, Apple silicon" goes under macOS as "Apple silicon". */
const DOWNLOAD_GROUPS = DOWNLOADS.reduce<Array<{ os: string; items: Array<(typeof DOWNLOADS)[number] & { chip: string }> }>>((groups, item) => {
  const [os = item.label, chip = "x64"] = item.label.split(", ")
  const group = groups.find((candidate) => candidate.os === os) ?? groups[groups.push({ os, items: [] }) - 1]!
  group.items.push({ ...item, chip })
  return groups
}, [])

function defaultPlatform(): number {
  return typeof navigator !== "undefined" && /win/i.test(navigator.platform || navigator.userAgent) ? 1 : 0
}

/** The install steps: the command to run, a prompt for your agent, or a download. */
export function InstallPrompt() {
  const [platform, setPlatform] = useState(defaultPlatform)
  const manual = INSTALL_COMMANDS[platform]
  return (
    <div className="min-w-0 space-y-5">
      <Step
        title="Run one line"
        aside={
          <div className="flex rounded-md bg-muted p-0.5" role="tablist" aria-label="Platform">
            {INSTALL_COMMANDS.map((item, index) => (
              <button
                key={item.label}
                type="button"
                role="tab"
                aria-selected={index === platform}
                onClick={() => setPlatform(index)}
                className={cn("rounded-[5px] px-2.5 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-foreground/20", index === platform ? "bg-background text-foreground shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted-foreground hover:text-foreground")}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
      >
        <div className={cn(TRAY, "flex items-center gap-3 py-2 pr-2 pl-4")}>
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[13px] text-foreground/85">{manual.command}</code>
          <CopyButton text={manual.command} label={`Copy the ${manual.label} command`} />
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">Installs the app and keeps it up to date. Open Underleaf from your apps, or type <code className="font-mono text-foreground/80">underleaf</code> in a terminal. To use it from your favorite agent, paste the prompt the installer prints into it, or copy it from Settings &gt; AI agents in the app.</p>
      </Step>

      <Step title="Or ask your agent" aside={<CopyButton text={AGENT_INSTALL_PROMPT} label="Copy the agent prompt" />}>
        <div className={cn(TRAY, "relative px-4 py-3")}>
          <p className="line-clamp-3 font-mono text-xs leading-relaxed text-foreground/70" data-testid="agent-install-prompt">
            {AGENT_INSTALL_PROMPT}
          </p>
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">Paste it into your agent. It installs Underleaf and connects itself.</p>
      </Step>

      <details className="group">
        <summary className="flex min-h-7 cursor-default list-none items-center gap-1.5 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
          <CaretRightIcon className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" />
          Or download the app
        </summary>
        <div className="mt-2.5 space-y-2.5">
          <div className={cn(TRAY, "divide-y divide-border px-4")} data-testid="app-downloads">
            {DOWNLOAD_GROUPS.map((group) => (
              <div key={group.os} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-[13px] text-foreground/85">{group.os}</span>
                <span className="flex gap-1.5">
                  {group.items.map((item) => (
                    <a key={item.file} href={item.href} aria-label={`Download for ${item.label}`} className={cn(CHIP, "h-7")}>
                      <DownloadSimpleIcon className="size-3.5 text-foreground/45" />
                      {item.chip}
                    </a>
                  ))}
                </span>
              </div>
            ))}
          </div>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            On a Mac, a downloaded app is blocked as “cannot be verified”. Move Underleaf to Applications, then run this once in Terminal:
          </p>
          <div className={cn(TRAY, "flex items-center gap-3 py-2 pr-2 pl-4")}>
            <code className="min-w-0 flex-1 break-all font-mono text-[12.5px] leading-relaxed text-foreground/85" data-testid="mac-quarantine-command">{MAC_QUARANTINE_COMMAND}</code>
            <CopyButton text={MAC_QUARANTINE_COMMAND} label="Copy the Mac command" />
          </div>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            The one line above never needs this. Every version is on <a href={RELEASES_HREF} className="text-foreground/80 underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">GitHub</a>.
          </p>
        </div>
      </details>
    </div>
  )
}

function hashIsInstall() {
  return typeof window !== "undefined" && window.location.hash === INSTALL_HASH
}

/** Mounted once on the landing page: opens when the URL hash is #install, clears it on close. */
export function InstallDialog() {
  const [open, setOpen] = useState(hashIsInstall)
  const heading = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const sync = () => setOpen(hashIsInstall())
    window.addEventListener("hashchange", sync)
    return () => window.removeEventListener("hashchange", sync)
  }, [])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next && hashIsInstall()) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent initialFocus={heading} className={INSTALL_DIALOG}>
        <div ref={heading} tabIndex={-1} className="flex items-center gap-4 pr-6 outline-none">
          <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-12 shrink-0 drop-shadow-[0_4px_10px_rgb(0_0_0/0.12)]" />
          <div>
            <DialogTitle className="font-display text-[1.75rem] leading-tight font-normal text-foreground">Install Underleaf</DialogTitle>
            <DialogDescription className="mt-0.5 text-sm text-muted-foreground">Free on Mac, Windows and Linux. No account.</DialogDescription>
          </div>
        </div>
        <InstallPrompt />
      </DialogContent>
    </Dialog>
  )
}

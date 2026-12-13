import { useEffect, useRef, useState, type ReactNode } from "react"
import { CheckIcon, CopyIcon, DownloadSimpleIcon } from "@phosphor-icons/react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { AGENT_INSTALL_PROMPT, DOWNLOADS, INSTALL_COMMANDS, MAC_QUARANTINE_COMMAND, RELEASES_HREF } from "@/lib/install-commands"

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

function CopyButton({ text, label, className }: { text: string; label: string; className?: string }) {
  const [copied, copy] = useCopy(text)
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copied" : label}
      className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-white px-2.5 text-xs font-medium text-foreground/75 shadow-[0_0_0_1px_rgb(15_15_25/0.1),0_1px_2px_rgb(15_15_25/0.05)] transition-colors hover:text-foreground", className)}
    >
      {copied ? <CheckIcon className="size-3.5 text-[#2f8f5b]" weight="bold" /> : <CopyIcon className="size-3.5" />}
      {copied ? "Copied" : "Copy"}
    </button>
  )
}

/** The soft tray every step sits in, as on the landing page's cards. */
const TRAY = "rounded-[14px] bg-[oklch(0.972_0.004_80)]"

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
    <div className="min-w-0 space-y-6">
      <Step
        title="Run one line"
        aside={
          <div className="flex rounded-md bg-[oklch(0.955_0.004_80)] p-0.5" role="tablist" aria-label="Platform">
            {INSTALL_COMMANDS.map((item, index) => (
              <button
                key={item.label}
                type="button"
                role="tab"
                aria-selected={index === platform}
                onClick={() => setPlatform(index)}
                className={cn("rounded-[5px] px-2.5 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-foreground/20", index === platform ? "bg-white text-foreground shadow-[0_0_0_1px_rgb(15_15_25/0.08),0_1px_2px_rgb(15_15_25/0.06)]" : "text-muted-foreground hover:text-foreground")}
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
        <p className="text-[13px] leading-relaxed text-muted-foreground">Installs the app and keeps it up to date. Open Underleaf from your apps, or type <code className="font-mono text-foreground/80">underleaf</code> in a terminal.</p>
      </Step>

      <Step title="Or ask your agent" aside={<CopyButton text={AGENT_INSTALL_PROMPT} label="Copy the agent prompt" />}>
        <div className={cn(TRAY, "relative px-4 py-3")}>
          <p className="line-clamp-3 font-mono text-xs leading-relaxed text-foreground/70" data-testid="agent-install-prompt">
            {AGENT_INSTALL_PROMPT}
          </p>
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">Paste it into Claude, Codex or OpenCode. It installs Underleaf and connects itself.</p>
      </Step>

      <Step title="Or download the app">
        <div className={cn(TRAY, "divide-y divide-[rgb(15_15_25/0.06)] px-4")} data-testid="app-downloads">
          {DOWNLOAD_GROUPS.map((group) => (
            <div key={group.os} className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-[13px] text-foreground/85">{group.os}</span>
              <span className="flex gap-1.5">
                {group.items.map((item) => (
                  <a key={item.file} href={item.href} aria-label={`Download for ${item.label}`} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white px-2.5 text-xs font-medium text-foreground/75 shadow-[0_0_0_1px_rgb(15_15_25/0.1),0_1px_2px_rgb(15_15_25/0.05)] transition-colors hover:text-foreground">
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
      </Step>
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
      <DialogContent initialFocus={heading} className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] gap-6 overflow-y-auto rounded-[24px] bg-white p-6 shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_24px_60px_rgb(15_15_25/0.18)] sm:max-w-[34rem] sm:p-8">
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

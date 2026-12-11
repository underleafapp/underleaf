import { useEffect, useState } from "react"
import { CheckIcon, CopyIcon } from "@phosphor-icons/react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { AGENT_INSTALL_PROMPT, DOWNLOADS, INSTALL_COMMANDS, RELEASES_HREF } from "@/lib/install-commands"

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
      className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-85", className)}
    >
      {copied ? <CheckIcon className="size-3.5" weight="bold" /> : <CopyIcon className="size-3.5" weight="bold" />}
      {copied ? "Copied" : "Copy"}
    </button>
  )
}

/** The install steps: a prompt for your agent, or the command to run yourself. */
export function InstallPrompt() {
  const [platform, setPlatform] = useState(0)
  const manual = INSTALL_COMMANDS[platform]
  return (
    <div className="min-w-0 space-y-5">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-ui font-medium text-foreground">Ask your agent</h3>
          <CopyButton text={AGENT_INSTALL_PROMPT} label="Copy the agent prompt" />
        </div>
        <p className="text-xs text-muted-foreground">Paste this into your agent. It installs Underleaf and connects itself.</p>
        <p
          className="max-h-28 overflow-y-auto rounded-xl break-words bg-muted/60 px-3.5 py-3 font-mono text-[11px] leading-relaxed text-foreground/75"
          data-testid="agent-install-prompt"
        >
          {AGENT_INSTALL_PROMPT}
        </p>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-ui font-medium text-foreground">Or run it yourself</h3>
          <div className="flex gap-1" role="tablist" aria-label="Platform">
            {INSTALL_COMMANDS.map((item, index) => (
              <button
                key={item.label}
                type="button"
                role="tab"
                aria-selected={index === platform}
                onClick={() => setPlatform(index)}
                className={cn("rounded-full px-2.5 py-1 text-xs font-medium transition-colors", index === platform ? "bg-fill-selected text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl bg-muted/60 py-2 pr-2 pl-3.5">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-foreground/85">{manual.command}</code>
          <CopyButton text={manual.command} label={`Copy the ${manual.label} command`} />
        </div>
        <p className="text-xs text-muted-foreground">It installs the app and keeps it up to date. Open Underleaf from your apps, or type <code className="font-mono">underleaf</code> in a terminal.</p>
      </section>

      <section className="space-y-2">
        <h3 className="text-ui font-medium text-foreground">Or download the app</h3>
        <ul className="flex flex-wrap gap-1.5" data-testid="app-downloads">
          {DOWNLOADS.map((item) => (
            <li key={item.file}>
              <a href={item.href} className="inline-flex rounded-full bg-muted/60 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-fill-hover">
                {item.label}
              </a>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Every version is on <a href={RELEASES_HREF} className="underline underline-offset-2">GitHub</a>. On a Mac, the command above opens without a security warning; a browser download may ask you to allow it in System Settings.
        </p>
      </section>
    </div>
  )
}

function hashIsInstall() {
  return typeof window !== "undefined" && window.location.hash === INSTALL_HASH
}

/** Mounted once on the landing page: opens when the URL hash is #install, clears it on close. */
export function InstallDialog() {
  const [open, setOpen] = useState(hashIsInstall)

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
      <DialogContent className="grid-cols-[minmax(0,1fr)] gap-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Install Underleaf</DialogTitle>
          <DialogDescription>Free, on macOS, Windows and Linux. No account.</DialogDescription>
        </DialogHeader>
        <InstallPrompt />
      </DialogContent>
    </Dialog>
  )
}

import { useState, type ReactNode } from "react"
import { CaretRightIcon, CheckIcon, CopyIcon, DownloadSimpleIcon } from "@underleaf/document-export/product-icons"
import { cn } from "@/lib/utils"
import { AGENT_INSTALL_PROMPT, DOWNLOADS, INSTALL_COMMANDS, MAC_QUARANTINE_COMMAND, RELEASES_HREF } from "@/lib/install-commands"

/** The install dialog's frame: one fixed width, contained in the window, in the theme's own surface. */
export const INSTALL_DIALOG = "max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto rounded-[20px] bg-popover p-6 shadow-[0_0_0_1px_var(--border),0_24px_60px_rgb(0_0_0/0.18)] sm:max-w-[30rem] sm:p-7"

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

function CopyButton({ text, label, children = "Copy" }: { text: string; label: string; children?: ReactNode }) {
  const [copied, copy] = useCopy(text)
  return (
    <button type="button" onClick={copy} aria-label={copied ? "Copied" : label} className={cn(CHIP, "h-8")}>
      {copied ? <CheckIcon className="size-3.5 text-[#2f8f5b]" strokeWidth={2.3} /> : <CopyIcon className="size-3.5" />}
      {copied ? "Copied" : children}
    </button>
  )
}

/** The soft tray every row sits in; theme tokens, so it reads in dark mode too. */
const TRAY = "rounded-[12px] bg-muted"

/** A quiet segmented control: the platform's 6px corners, the chosen segment raised on the page's surface. */
export function Segmented<T extends string>({ label, options, value, onChange, className }: {
  label: string
  options: ReadonlyArray<{ id: T; label: string }>
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex rounded-md bg-muted p-0.5", className)}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === value}
          onClick={() => onChange(option.id)}
          className={cn(
            "flex-1 rounded-[5px] px-2.5 py-1 text-xs font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-foreground/20",
            option.id === value ? "bg-background text-foreground shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/0.06)]" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export type Platform = "unix" | "windows"

export function defaultPlatform(): Platform {
  return typeof navigator !== "undefined" && /win/i.test(navigator.platform || navigator.userAgent) ? "windows" : "unix"
}

/** "Run in a terminal", with the platform's switch beside it. */
export function PlatformPicker({ value, onChange }: { value: Platform; onChange: (value: Platform) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px] text-muted-foreground">Run in a terminal</span>
      <Segmented
        label="Platform"
        value={value}
        onChange={onChange}
        options={[{ id: "unix", label: "macOS / Linux" }, { id: "windows", label: "Windows" }]}
      />
    </div>
  )
}

/**
 * One way to install, in two rows: the line to run (with what it does under it),
 * and a prompt that asks your agent to do it instead.
 */
export function InstallSteps({ commands, platform, note, prompt, children }: {
  commands: ReadonlyArray<{ label: string; command: string }>
  platform: Platform
  note: ReactNode
  prompt: string
  children?: ReactNode
}) {
  const command = (platform === "windows" ? commands[1] : commands[0]) ?? commands[0]!
  return (
    <div className="min-w-0 space-y-3">
      <div className={cn(TRAY, "flex items-center gap-3 py-2 pr-2 pl-4")}>
        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[13px] text-foreground/85 [scrollbar-width:none]">{command.command}</code>
        <CopyButton text={command.command} label={`Copy the ${command.label} command`} />
      </div>
      <p className="text-[13px] leading-relaxed text-muted-foreground">{note}</p>
      <div className={cn(TRAY, "flex items-center gap-3 py-2 pr-2 pl-4")}>
        <span className="min-w-0 flex-1 text-[13px] text-foreground/85">Or let your agent install it</span>
        <CopyButton text={prompt} label="Copy the agent prompt">Copy prompt</CopyButton>
      </div>
      {children}
    </div>
  )
}

/** The downloads by system: "macOS, Apple silicon" goes under macOS as "Apple silicon". */
const DOWNLOAD_GROUPS = DOWNLOADS.reduce<Array<{ os: string; items: Array<(typeof DOWNLOADS)[number] & { chip: string }> }>>((groups, item) => {
  const [os = item.label, chip = "x64"] = item.label.split(", ")
  const group = groups.find((candidate) => candidate.os === os) ?? groups[groups.push({ os, items: [] }) - 1]!
  group.items.push({ ...item, chip })
  return groups
}, [])

/** The app's direct downloads, folded away: the line above is the way that needs nothing else. */
function AppDownloads() {
  return (
    <details className="group pt-1">
      <summary className="flex cursor-default list-none items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
        <CaretRightIcon className="size-3 transition-transform group-open:rotate-90" />
        Download it instead
      </summary>
      <div className="mt-3 space-y-3">
        <div className={cn(TRAY, "divide-y divide-border px-4")} data-testid="app-downloads">
          {DOWNLOAD_GROUPS.map((group) => (
            <div key={group.os} className="flex items-center justify-between gap-3 py-2">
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
          A downloaded Mac app is blocked as “cannot be verified”. Move it to Applications, then run this once:
        </p>
        <div className={cn(TRAY, "flex items-center gap-3 py-2 pr-2 pl-4")}>
          <code className="min-w-0 flex-1 break-all font-mono text-[12.5px] leading-relaxed text-foreground/85" data-testid="mac-quarantine-command">{MAC_QUARANTINE_COMMAND}</code>
          <CopyButton text={MAC_QUARANTINE_COMMAND} label="Copy the Mac command" />
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Every version is on <a href={RELEASES_HREF} className="text-foreground/80 underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">GitHub</a>.
        </p>
      </div>
    </details>
  )
}

/** The app's install steps: the line to run, a prompt for your agent, or a download. */
export function AppInstallSteps({ platform }: { platform: Platform }) {
  return (
    <InstallSteps
      commands={INSTALL_COMMANDS}
      platform={platform}
      prompt={AGENT_INSTALL_PROMPT}
      note={<>Installs the app and the <code className="font-mono text-foreground/80">underleaf</code> command, and keeps them up to date.</>}
    >
      <AppDownloads />
    </InstallSteps>
  )
}

/** The app's install steps with their own platform switch, for the browser editor's download dialog. */
export function InstallPrompt() {
  const [platform, setPlatform] = useState(defaultPlatform)
  return (
    <div className="min-w-0 space-y-3">
      <PlatformPicker value={platform} onChange={setPlatform} />
      <AppInstallSteps platform={platform} />
    </div>
  )
}

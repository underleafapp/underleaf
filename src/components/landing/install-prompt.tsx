import { useState } from "react"
import { CheckIcon, CopyIcon } from "@phosphor-icons/react"
import { landingPaperCard } from "@/components/landing/landing-card"
import { Doodle, Scrawl } from "@/components/landing/doodles"
import { cn } from "@/lib/utils"

export const INSTALL_COMMANDS = [
  { label: "macOS / Linux", command: "curl -fsSL https://underleaf.xyz/install.sh | sh" },
  { label: "Windows", command: 'powershell -c "irm https://underleaf.xyz/install.ps1 | iex"' },
  { label: "npm", command: "npm install -g underleaf && underleaf setup" },
] as const

export const AGENT_INSTALL_PROMPT =
  `Install Underleaf for me. On macOS or Linux run \`${INSTALL_COMMANDS[0].command}\`; on Windows run \`${INSTALL_COMMANDS[1].command}\`. ` +
  "It installs the underleaf CLI and connects you to it (MCP server and Underleaf skill). " +
  "Then ask me which tool set I want, and explain the choice: " +
  "\"All tools\" (the default, recommended) gives you every Underleaf tool over MCP. " +
  "\"Core only\" gives you just the document, apply, read, render and history tools, which halves the tool definitions loaded on every turn, though in Underleaf's benchmarks that saved almost nothing; " +
  "it leaves out import, templates, cloud push/pull, assets and render jobs over MCP, which you could still reach through the underleaf CLI. " +
  "If I pick core only, run `underleaf setup --tools core`. " +
  "Finally run `underleaf doctor --json` to confirm it works, and tell me to restart you so the Underleaf tools load."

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

/** The hero's second action: copy the install prompt to paste into your agent. */
export function CopyPromptButton() {
  const [copied, copy] = useCopy(AGENT_INSTALL_PROMPT)
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-foreground ring-1 ring-[rgb(15_15_25/0.12)] shadow-[0_1px_2px_rgb(15_15_25/0.06)] transition-colors hover:bg-[#f4f4f5]"
    >
      {copied ? <CheckIcon className="size-4" weight="bold" /> : <CopyIcon className="size-4" />}
      {copied ? "Copied, paste it into your agent" : "Copy prompt for your agent"}
    </button>
  )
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

/** A prompt to paste into your agent: it installs the CLI and connects itself. */
export function InstallPrompt() {
  const [platform, setPlatform] = useState(0)
  const manual = INSTALL_COMMANDS[platform]
  return (
    <div id="install" className="relative mx-auto mt-16 max-w-3xl scroll-mt-24 md:mt-20">
      <div className="pointer-events-none absolute -top-9 left-4 flex items-end gap-1 text-foreground/60 md:-left-6" aria-hidden>
        <Scrawl className="-rotate-2 text-2xl">paste this into your agent</Scrawl>
        <Doodle kind="arrow-down" className="h-9 w-8 translate-y-3" />
      </div>
      <div className={cn(landingPaperCard, "p-5 md:p-6")}>
        <div className="flex items-start gap-4">
          <p className="flex-1 font-mono text-[12px] leading-relaxed text-foreground/85" data-testid="agent-install-prompt">
            {AGENT_INSTALL_PROMPT}
          </p>
          <CopyButton text={AGENT_INSTALL_PROMPT} label="Copy the agent prompt" />
        </div>
        <div className="mt-5 border-t border-dashed border-[rgb(15_15_25/0.14)] pt-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <Scrawl className="text-lg text-foreground/55">or run it yourself</Scrawl>
            <div className="flex gap-1" role="tablist" aria-label="Platform">
              {INSTALL_COMMANDS.map((item, index) => (
                <button
                  key={item.label}
                  type="button"
                  role="tab"
                  aria-selected={index === platform}
                  onClick={() => setPlatform(index)}
                  className={cn("rounded-full px-2.5 py-1 font-medium transition-colors", index === platform ? "bg-[#ececee] text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3 rounded-xl bg-[#f4f4f5] px-4 py-2.5">
            <code className="flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12px] text-foreground/85">{manual.command}</code>
            <CopyButton text={manual.command} label={`Copy the ${manual.label} command`} className="bg-transparent px-2 text-foreground ring-1 ring-[rgb(15_15_25/0.15)]" />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Installs the <code className="font-mono">underleaf</code> CLI, connects your agents (MCP server and skill), and keeps itself current with{" "}
            <code className="font-mono">underleaf update</code>.
          </p>
        </div>
      </div>
    </div>
  )
}

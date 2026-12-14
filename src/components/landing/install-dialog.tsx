import { useEffect, useRef, useState } from "react"
import { LeafIcon } from "@phosphor-icons/react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { AGENT_CLI_INSTALL_PROMPT, CLI_INSTALL_COMMANDS } from "@/lib/install-cli-commands"
import { CommandStep, INSTALL_DIALOG, InstallPrompt, PromptStep } from "./install-prompt"

/** The landing page's install links point here; the dialog opens while the URL carries it. */
export const INSTALL_HASH = "#install"

type Product = "app" | "cli"

const PRODUCTS: ReadonlyArray<{ id: Product; title: string; line: string }> = [
  { id: "app", title: "Desktop app", line: "Write, export PDFs and run your agents on the page." },
  { id: "cli", title: "Just the command line", line: "Use Underleaf from Claude, Codex, Cursor or ChatGPT. No app." },
]

/** The two things to install, as a pair of radio cards: the app, or only the command line and its MCP server. */
function ProductPicker({ product, onChange }: { product: Product; onChange: (product: Product) => void }) {
  return (
    <div role="radiogroup" aria-label="What to install" className="grid gap-2 sm:grid-cols-2">
      {PRODUCTS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="radio"
          aria-checked={product === item.id}
          onClick={() => onChange(item.id)}
          className={cn(
            "flex items-start gap-3 rounded-[14px] p-3 text-left outline-none transition-[background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-foreground/20",
            product === item.id ? "bg-background shadow-[0_0_0_1.5px_var(--foreground),0_1px_2px_rgb(0_0_0/0.06)]" : "bg-muted hover:bg-muted/70",
          )}
        >
          {item.id === "app" ? (
            <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-8 shrink-0" />
          ) : (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-foreground text-background"><LeafIcon className="size-[18px]" weight="fill" /></span>
          )}
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">{item.title}</span>
            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{item.line}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/** Only the `underleaf` command line and its MCP server, for people who use Underleaf from their own agent. */
export function CliInstallPrompt() {
  return (
    <div className="min-w-0 space-y-5">
      <CommandStep commands={CLI_INSTALL_COMMANDS}>
        Installs the <code className="font-mono text-foreground/80">underleaf</code> command and its MCP server. It ends by printing a prompt: paste it into your agent and it connects itself. In ChatGPT's desktop app, add the line it prints under Settings &gt; MCP servers.
      </CommandStep>
      <PromptStep prompt={AGENT_CLI_INSTALL_PROMPT}>Paste it into an agent that can run commands. It installs the command line and connects itself.</PromptStep>
    </div>
  )
}

function hashIsInstall() {
  return typeof window !== "undefined" && window.location.hash === INSTALL_HASH
}

/** Mounted once on the landing page: opens when the URL hash is #install, clears it on close. */
export function InstallDialog() {
  const [open, setOpen] = useState(hashIsInstall)
  const [product, setProduct] = useState<Product>("app")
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
        <ProductPicker product={product} onChange={setProduct} />
        {product === "app" ? <InstallPrompt /> : <CliInstallPrompt />}
      </DialogContent>
    </Dialog>
  )
}

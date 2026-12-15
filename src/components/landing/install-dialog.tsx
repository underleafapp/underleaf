import { useEffect, useRef, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { AGENT_CLI_INSTALL_PROMPT, CLI_INSTALL_COMMANDS } from "@/lib/install-cli-commands"
import { AppInstallSteps, defaultPlatform, INSTALL_DIALOG, InstallSteps, PlatformPicker, Segmented } from "./install-prompt"

/** The landing page's install links point here; the dialog opens while the URL carries it. */
export const INSTALL_HASH = "#install"

type Product = "app" | "cli"

const PRODUCTS: ReadonlyArray<{ id: Product; label: string }> = [
  { id: "app", label: "Desktop app" },
  { id: "cli", label: "Command line only" },
]

function hashIsInstall() {
  return typeof window !== "undefined" && window.location.hash === INSTALL_HASH
}

/**
 * Mounted once on the landing page: opens when the URL hash is #install, clears it on close.
 * Both products are laid out in the same cell and only one is shown, so switching never resizes the dialog.
 */
export function InstallDialog() {
  const [open, setOpen] = useState(hashIsInstall)
  const [product, setProduct] = useState<Product>("app")
  const [platform, setPlatform] = useState(defaultPlatform)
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

  const pane = (id: Product) => cn("col-start-1 row-start-1 min-w-0", product !== id && "invisible")

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent initialFocus={heading} className={INSTALL_DIALOG}>
        <div ref={heading} tabIndex={-1} className="pr-6 outline-none">
          <DialogTitle className="font-display text-[1.625rem] leading-tight font-normal text-foreground">Install Underleaf</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">Free on Mac, Windows and Linux. No account.</DialogDescription>
        </div>
        <div className="space-y-3">
          <Segmented label="What to install" options={PRODUCTS} value={product} onChange={setProduct} className="[&>button]:py-1.5 [&>button]:text-[13px]" />
          <div className="pt-1">
            <PlatformPicker value={platform} onChange={setPlatform} />
          </div>
          <div className="grid">
            <div className={pane("app")} aria-hidden={product !== "app"} inert={product !== "app"}>
              {/* Keyed by the choice, so opened downloads fold away again when you switch and the size comes back. */}
              <AppInstallSteps key={product} platform={platform} />
            </div>
            <div className={pane("cli")} aria-hidden={product !== "cli"} inert={product !== "cli"}>
              <InstallSteps
                commands={CLI_INSTALL_COMMANDS}
                platform={platform}
                prompt={AGENT_CLI_INSTALL_PROMPT}
                note={<>Installs only the <code className="font-mono text-foreground/80">underleaf</code> command and its MCP server, then prints a prompt to paste into Claude, Codex, Cursor or ChatGPT.</>}
              />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

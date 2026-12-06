import type { ReactNode } from "react"
import { ArrowSquareOutIcon, GearSixIcon, LifebuoyIcon, RobotIcon, InfoIcon, type Icon } from "@phosphor-icons/react"

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Segmented } from "@/components/ui/segmented"
import { AgentSetupList } from "@/features/local-agent/agent-setup"
import { desktopApp } from "@/lib/desktop-app"
import { localTelemetry } from "@/lib/product-mode"
import { useThemeStore } from "@/lib/theme-store"
import { hasWindowMaterial, useWindowLook } from "@/lib/window-look"
import { cn } from "@/lib/utils"

import { useSettingsStore, type SettingsSection } from "./settings-store"
import { SUPPORT_LINKS } from "./support-links"

const SECTIONS: readonly { id: SettingsSection; label: string; icon: Icon }[] = [
  { id: "general", label: "General", icon: GearSixIcon },
  { id: "agents", label: "AI agents", icon: RobotIcon },
  { id: "help", label: "Help & support", icon: LifebuoyIcon },
  { id: "about", label: "About", icon: InfoIcon },
]

/** A group of rows on a faint inset, as a macOS settings pane draws them. */
function Group({ children }: { children: ReactNode }) {
  return <div className="rounded-xl bg-secondary/70 px-4 ring-1 ring-line">{children}</div>
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-ui font-medium">{title}</p>
        {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="w-56 shrink-0">{children}</div>
    </div>
  )
}

function General() {
  const theme = useThemeStore((state) => state.theme)
  const setTheme = useThemeStore((state) => state.setTheme)
  const material = useWindowLook((state) => state.material)
  const setMaterial = useWindowLook((state) => state.setMaterial)
  const analytics = localTelemetry()
  return (
    <Group>
      <Row title="Appearance" hint="Light, dark, or follow the system.">
        <Segmented label="Appearance" value={theme} onChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "Auto" }]} />
      </Row>
      {hasWindowMaterial() ? (
        <Row title="Window" hint="Let the window pick up a little of your desktop.">
          <Segmented label="Window material" value={material} onChange={setMaterial} options={[{ value: "translucent", label: "Translucent" }, { value: "opaque", label: "Opaque" }]} />
        </Row>
      ) : null}
      <Row title="Usage analytics" hint={analytics ? "Anonymous and without document content. Turn off with `underleaf telemetry off`." : "Off. Nothing is reported."}>
        <p className="text-right text-xs text-muted-foreground">{analytics ? "On" : "Off"}</p>
      </Row>
    </Group>
  )
}

function LinkList({ links }: { links: readonly { label: string; hint: string; href: string }[] }) {
  return (
    <ul className="divide-y divide-line rounded-xl bg-secondary/70 px-4 ring-1 ring-line">
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-4 py-3">
            <span className="min-w-0">
              <span className="block text-ui font-medium">{link.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{link.hint}</span>
            </span>
            <ArrowSquareOutIcon className="size-4 shrink-0 text-muted-foreground" />
          </a>
        </li>
      ))}
    </ul>
  )
}

function About() {
  const version = localTelemetry()?.version
  const app = desktopApp()
  return (
    <div className="flex flex-col gap-4">
      <Group>
        <Row title="Underleaf" hint="A local-first document editor. Your documents are files on this computer."><p className="text-right text-xs text-muted-foreground">{version ? `Version ${version}` : app ? "Desktop app" : "In the browser"}</p></Row>
      </Group>
      <LinkList links={SUPPORT_LINKS.legal} />
    </div>
  )
}

const TITLES: Record<SettingsSection, { title: string; line: string }> = {
  general: { title: "General", line: "How Underleaf looks." },
  agents: { title: "AI agents", line: "Claude, Codex and Antigravity run on this computer. Underleaf never sees your sign-in." },
  help: { title: "Help & support", line: "Guides, answers and a way to reach us." },
  about: { title: "About", line: "Version and legal." },
}

/**
 * Settings, laid out like a macOS settings window: the section's name as the
 * title, a toolbar of tabs under it (a glyph over a label), then the pane.
 * Opened with Cmd+, or from the menu.
 */
export function SettingsDialog() {
  const open = useSettingsStore((state) => state.open)
  const section = useSettingsStore((state) => state.section)
  const close = useSettingsStore((state) => state.close)
  const openSettings = useSettingsStore((state) => state.openSettings)
  const head = TITLES[section]
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent showCloseButton className="flex h-[min(560px,calc(100vh-4rem))] w-[600px] max-w-[calc(100%-2rem)] cursor-default select-none flex-col gap-0 overflow-hidden rounded-xl bg-background/90 p-0 shadow-2xl ring-1 ring-black/10 backdrop-blur-2xl sm:max-w-[600px] dark:ring-white/10">
        <div className="relative shrink-0 border-b border-line bg-desk/70 pb-2 pt-3">
          <DialogTitle className="text-center font-sans text-[13px] font-semibold">{head.title}</DialogTitle>
          <DialogDescription className="sr-only">{head.line}</DialogDescription>
          <nav aria-label="Settings sections" className="mt-2 flex justify-center gap-1 px-4">
            {SECTIONS.map(({ id, label, icon: Glyph }) => (
              <button
                key={id}
                type="button"
                aria-current={section === id ? "page" : undefined}
                onClick={() => openSettings(id)}
                className={cn("flex w-[84px] cursor-default flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] transition-colors", section === id ? "bg-fill-selected text-brand" : "text-muted-foreground hover:bg-fill-hover hover:text-foreground")}
              >
                <Glyph className="size-6" weight={section === id ? "fill" : "regular"} />{label}
              </button>
            ))}
          </nav>
        </div>
        <div className="min-h-0 flex-1 select-text overflow-y-auto px-6 py-5">
          <p className="mb-4 text-center text-xs text-muted-foreground">{head.line}</p>
          {section === "general" ? <General /> : null}
          {section === "agents" ? <AgentSetupList /> : null}
          {section === "help" ? <LinkList links={SUPPORT_LINKS.help} /> : null}
          {section === "about" ? <About /> : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

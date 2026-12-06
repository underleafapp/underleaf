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
    <>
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
    </>
  )
}

function LinkList({ links }: { links: readonly { label: string; hint: string; href: string }[] }) {
  return (
    <ul className="divide-y divide-line">
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-4 rounded-md py-3 transition-colors hover:bg-fill-hover">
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
    <>
      <Row title="Underleaf" hint="A local-first document editor. Your documents are files on this computer."><p className="text-right text-xs text-muted-foreground">{version ? `Version ${version}` : app ? "Desktop app" : "In the browser"}</p></Row>
      <LinkList links={SUPPORT_LINKS.legal} />
    </>
  )
}

const TITLES: Record<SettingsSection, { title: string; line: string }> = {
  general: { title: "General", line: "How Underleaf looks." },
  agents: { title: "AI agents", line: "Claude, Codex and Antigravity run on this computer. Underleaf never sees your sign-in." },
  help: { title: "Help & support", line: "Guides, answers and a way to reach us." },
  about: { title: "About", line: "Version and legal." },
}

/** Settings: one dialog for everything configurable, opened with Cmd+, or from the menu. */
export function SettingsDialog() {
  const open = useSettingsStore((state) => state.open)
  const section = useSettingsStore((state) => state.section)
  const close = useSettingsStore((state) => state.close)
  const openSettings = useSettingsStore((state) => state.openSettings)
  const head = TITLES[section]
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent showCloseButton className="flex h-[min(520px,calc(100vh-4rem))] w-[720px] max-w-[calc(100%-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[720px]">
        <nav aria-label="Settings sections" className="flex w-[188px] shrink-0 flex-col gap-0.5 border-r border-line bg-desk/60 p-2 pt-4">
          {SECTIONS.map(({ id, label, icon: Glyph }) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              onClick={() => openSettings(id)}
              className={cn("menu-row flex cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-ui", section === id ? "bg-fill-selected font-medium" : "hover:bg-fill-hover")}
            >
              <Glyph className="size-4 shrink-0 text-muted-foreground" />{label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="px-6 pb-2 pt-5">
            <DialogTitle>{head.title}</DialogTitle>
            <DialogDescription className="mt-1 text-xs">{head.line}</DialogDescription>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
            {section === "general" ? <General /> : null}
            {section === "agents" ? <AgentSetupList /> : null}
            {section === "help" ? <LinkList links={SUPPORT_LINKS.help} /> : null}
            {section === "about" ? <About /> : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

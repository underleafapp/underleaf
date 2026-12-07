import { useEffect, useState, type ReactNode } from "react"
import { ArrowSquareOutIcon, GearSixIcon, LifebuoyIcon, RobotIcon, InfoIcon, type Icon } from "@phosphor-icons/react"

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Segmented } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"
import { AgentSetupList } from "@/features/local-agent/agent-setup"
import { ModelToggles } from "@/features/local-agent/model-toggles"
import { setAnalyticsCapturing } from "@/lib/analytics"
import { desktopApp } from "@/lib/desktop-app"
import { localTelemetry } from "@/lib/product-mode"
import { useThemeStore } from "@/lib/theme-store"
import { hasWindowMaterial, useWindowLook } from "@/lib/window-look"
import { cn } from "@/lib/utils"

import { useSettingsStore, type SettingsSection } from "./settings-store"
import { readAnalyticsChoice, saveAnalyticsChoice, type AnalyticsChoice } from "./analytics-choice-client"
import { SUPPORT_LINKS } from "./support-links"

const SECTIONS: readonly { id: SettingsSection; label: string; icon: Icon }[] = [
  { id: "general", label: "General", icon: GearSixIcon },
  { id: "agents", label: "AI agents", icon: RobotIcon },
  { id: "help", label: "Help & support", icon: LifebuoyIcon },
  { id: "about", label: "About", icon: InfoIcon },
]

/** A group of rows on a faint inset, as a macOS settings pane draws them. */
function Group({ children }: { children: ReactNode }) {
  return <div className="rounded-lg bg-background/60 px-3 ring-1 ring-line">{children}</div>
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0">
      <div className="min-w-0">
        <p className="text-ui">{title}</p>
        {hint ? <p className="text-2xs leading-snug text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="w-44 shrink-0">{children}</div>
    </div>
  )
}

/** The usage-analytics choice, kept by the local server in the same file `underleaf telemetry` writes. */
function useAnalyticsChoice() {
  const [state, setState] = useState<AnalyticsChoice | null>(null)
  useEffect(() => {
    let current = true
    readAnalyticsChoice().then((value) => { if (current) setState(value) }).catch(() => undefined)
    return () => { current = false }
  }, [])
  const change = (enabled: boolean) => {
    const before = state
    setState((now) => now ? { ...now, enabled } : now)
    saveAnalyticsChoice(enabled)
      .then((value) => { setState(value); setAnalyticsCapturing(value.enabled) })
      .catch(() => setState(before))
  }
  return { state, change }
}

function General() {
  const theme = useThemeStore((state) => state.theme)
  const setTheme = useThemeStore((state) => state.setTheme)
  const material = useWindowLook((state) => state.material)
  const setMaterial = useWindowLook((state) => state.setMaterial)
  const analytics = useAnalyticsChoice()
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
      {analytics.state ? (
        <Row title="Usage analytics" hint={analytics.state.locked ? "Set by an environment variable (DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI) on this computer." : "Anonymous, and never your documents. Turning it back on takes effect the next time Underleaf starts."}>
          <div className="flex justify-end"><Switch checked={analytics.state.enabled} disabled={analytics.state.locked} onCheckedChange={analytics.change} /></div>
        </Row>
      ) : null}
    </Group>
  )
}

function LinkList({ links }: { links: readonly { label: string; hint: string; href: string }[] }) {
  return (
    <ul className="divide-y divide-line rounded-lg bg-background/60 px-3 ring-1 ring-line">
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-4 py-2">
            <span className="min-w-0">
              <span className="block text-ui">{link.label}</span>
              <span className="block text-2xs text-muted-foreground">{link.hint}</span>
            </span>
            <ArrowSquareOutIcon className="size-4 shrink-0 text-muted-foreground" />
          </a>
        </li>
      ))}
    </ul>
  )
}

function About() {
  const app = desktopApp()
  const version = app?.appVersion ?? localTelemetry()?.version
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
  agents: { title: "AI agents", line: "Claude, Codex, Antigravity and OpenCode run on this computer. Turn off the ones you do not use. Underleaf never sees your sign-in." },
  help: { title: "Help & support", line: "Guides, answers and a way to reach us." },
  about: { title: "About", line: "Version and legal." },
}

function Pane({ section }: { section: SettingsSection }) {
  const head = TITLES[section]
  return (
    <>
      <p className="mb-3 px-1 text-2xs text-muted-foreground">{head.line}</p>
      {section === "general" ? <General /> : null}
      {section === "agents" ? <><AgentSetupList /><ModelToggles /></> : null}
      {section === "help" ? <LinkList links={SUPPORT_LINKS.help} /> : null}
      {section === "about" ? <About /> : null}
    </>
  )
}

function Toolbar({ section, onSection, title }: { section: SettingsSection; onSection: (id: SettingsSection) => void; title: ReactNode }) {
  return (
    <>
      {title}
      <nav aria-label="Settings sections" className="mt-1.5 flex justify-center gap-0.5 px-4">
        {SECTIONS.map(({ id, label, icon: Glyph }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            onClick={() => onSection(id)}
            className={cn("flex w-[76px] cursor-default flex-col items-center gap-0.5 rounded-md px-2 py-1 text-2xs outline-none transition-colors focus-visible:outline-none", section === id ? "bg-black/[0.07] text-foreground dark:bg-white/10" : "text-muted-foreground hover:text-foreground")}
          >
            <Glyph className="size-[22px]" />{label}
          </button>
        ))}
      </nav>
    </>
  )
}

/**
 * Settings as a window of its own (the desktop app, route `/settings`): a
 * toolbar of tabs under the title, then the pane, as a macOS settings window.
 */
export function SettingsWindow({ section, onSection }: { section: SettingsSection; onSection: (id: SettingsSection) => void }) {
  useEffect(() => {
    document.documentElement.classList.add("launcher-window")
    document.title = "Settings"
    // Escape closes the Settings window, as it closes the dialog in the browser.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) void desktopApp()?.closeWindow?.()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.documentElement.classList.remove("launcher-window")
    }
  }, [])
  return (
    <div className="flex h-screen cursor-default select-none flex-col">
      <div data-app-drag className="shrink-0 border-b border-line pb-2 pt-3">
        <Toolbar section={section} onSection={onSection} title={<h1 className="pt-0.5 text-center font-sans text-ui font-semibold">{TITLES[section].title}</h1>} />
      </div>
      <div className="min-h-0 flex-1 select-text overflow-y-auto px-5 py-4"><Pane section={section} /></div>
    </div>
  )
}

/** Settings in a dialog, for the editor in a browser. In the desktop app they are a window (`SettingsWindow`). */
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
          <Toolbar section={section} onSection={openSettings} title={<><DialogTitle className="text-center font-sans text-ui font-semibold">{head.title}</DialogTitle><DialogDescription className="sr-only">{head.line}</DialogDescription></>} />
        </div>
        <div className="min-h-0 flex-1 select-text overflow-y-auto px-5 py-4"><Pane section={section} /></div>
      </DialogContent>
    </Dialog>
  )
}

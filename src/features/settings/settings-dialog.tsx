import { Swatch } from "@/components/ui/swatch"
import { PanelSection, SettingRow } from "@/components/ui/inspector"
import { useEffect, useState, type ReactNode } from "react"
import { ArrowSquareOutIcon, CaretRightIcon } from "@underleaf/document-export/product-icons"

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Segmented } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"
import { AboutUpdates } from "@/features/app-update/update-settings"
import { AgentSettings } from "@/features/local-agent/agent-settings"
import { ConnectApps } from "@/features/local-agent/connect-apps"
import { setAnalyticsCapturing } from "@/lib/analytics"
import { desktopApp, type CommandLineStatus } from "@/lib/desktop-app"
import { ACCENTS, setAccent, useAccent } from "@/lib/app-accent"
import { appIconImage, useAppIcon, type AppIcon } from "@/lib/app-icon"
import { localTelemetry } from "@/lib/product-mode"
import { useThemeStore } from "@/lib/theme-store"
import { setSidebarSide, useSidebarSide } from "@/features/page-settings/sidebar-side"
import { cn } from "@/lib/utils"

import { AccountSettings } from "./account-settings"
import { NewDocumentSettings } from "./new-document-settings"
import { useSettingsStore, type SettingsSection } from "./settings-store"
import { readAnalyticsChoice, saveAnalyticsChoice, type AnalyticsChoice } from "./analytics-choice-client"
import { SUPPORT_LINKS } from "./support-links"

const SECTIONS = [
  { id: "general", label: "General" },
  { id: "documents", label: "Documents" },
  { id: "account", label: "Account" },
  { id: "agents", label: "AI" },
  { id: "help", label: "Help" },
  { id: "about", label: "About" },
] as const

function AccentPicker() {
  const accent = useAccent()
  return (
    <div role="radiogroup" aria-label="Accent color" className="flex items-center justify-end gap-1">
      {ACCENTS.map((option) => (
        <Swatch color={option.swatch}
          key={option.id}
          type="button"
          aria-checked={accent === option.id}
          aria-label={option.label}
          title={option.label}
          onClick={() => setAccent(option.id)}
          className="size-4"
        />
      ))}
    </div>
  )
}

function IconPicker({ icon, onChange }: { icon: AppIcon; onChange: (icon: AppIcon) => void }) {
  return (
    <div role="radiogroup" aria-label="App icon" className="flex items-start justify-end gap-3">
      {(["light", "dark"] as const).map((option) => (
        <button key={option} type="button" role="radio" aria-checked={icon === option} onClick={() => onChange(option)} className="group flex cursor-default flex-col items-center gap-1 ui-focus">
          <span className={cn("rounded-xl p-0.5 ring-2 transition-colors", icon === option ? "ring-brand" : "ring-transparent group-hover:ring-line-strong")}>
            <img src={appIconImage(option)} alt="" draggable={false} className="size-10" />
          </span>
          <span className={cn("text-2xs", icon === option ? "text-foreground" : "text-muted-foreground")}>{option === "light" ? "Light" : "Dark"}</span>
        </button>
      ))}
    </div>
  )
}

/** The usage-analytics choice, kept by the app in its settings file. */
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

/** `underleaf` in a terminal: the app's own program, put on the PATH and updated with the app. */
function CommandLine() {
  const commandLine = desktopApp()?.commandLine
  const [state, setState] = useState<CommandLineStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let current = true
    commandLine?.status().then((value) => { if (current) setState(value) }, () => undefined)
    return () => { current = false }
  }, [commandLine])
  if (!commandLine || !state) return null
  const ready = state.installed && state.onPath
  const install = () => {
    setBusy(true)
    setError("")
    commandLine.install().then(setState, (reason: unknown) => setError(String(reason))).finally(() => setBusy(false))
  }
  const hint = error || (ready
    ? `Run underleaf in a new terminal to read, check and print documents, or serve them to agents. It updates with the app.`
    : `Read, check and print documents from a terminal, and serve them to agents. Installs ${state.path} and adds it to your PATH.`)
  return (
    <SettingRow title="Command line" wide hint={hint}>
      <div className="flex justify-end">
        {ready ? <span className="text-ui text-muted-foreground" data-testid="command-line-installed">Installed</span> : <Button size="sm" variant="outline" disabled={busy} onClick={install}>{busy ? "Installing…" : "Install"}</Button>}
      </div>
    </SettingRow>
  )
}

function General() {
  const theme = useThemeStore((state) => state.theme)
  const setTheme = useThemeStore((state) => state.setTheme)
  const analytics = useAnalyticsChoice()
  const sidebarSide = useSidebarSide()
  const [icon, setIcon] = useAppIcon()
  return (
    <>
      <PanelSection title="Workspace">
        <SettingRow title="Appearance">
          <Segmented label="Appearance" value={theme} onChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "Auto" }]} />
        </SettingRow>
        <SettingRow title="Accent color" wide>
          <AccentPicker />
        </SettingRow>
        {setIcon ? (
          <SettingRow title="App icon" wide>
            <IconPicker icon={icon} onChange={setIcon} />
          </SettingRow>
        ) : null}
        <SettingRow title="Sidebar" hint="The outline sits on the opposite side.">
          <Segmented label="Sidebar" value={sidebarSide} onChange={setSidebarSide} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} />
        </SettingRow>
      </PanelSection>
      {(analytics.state || desktopApp()?.commandLine) && <PanelSection title="System">
        {analytics.state ? (
          <SettingRow title="Usage analytics" wide hint={analytics.state.locked ? "Set by an environment variable (DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI) on this computer." : "Anonymous, and never your documents. Turning it back on takes effect the next time Underleaf starts."}>
            <div className="flex justify-end"><Switch aria-label="Usage analytics" checked={analytics.state.enabled} disabled={analytics.state.locked} onCheckedChange={analytics.change} /></div>
          </SettingRow>
        ) : null}
        <CommandLine />
      </PanelSection>}
    </>
  )
}

function LinkList({ title, links }: { title: string; links: readonly { label: string; hint: string; href: string }[] }) {
  return (
    <PanelSection title={title}>
      <ul className="divide-y divide-line">
        {links.map((link) => (
          <li key={link.href}>
            <a href={link.href} target="_blank" rel="noreferrer" className="ui-focus -mx-1 flex items-center justify-between gap-4 rounded-md px-1 py-2 hover:bg-fill-hover">
              <span className="min-w-0">
                <span className="block text-ui">{link.label}</span>
                <span className="block text-xs text-muted-foreground">{link.hint}</span>
              </span>
              <ArrowSquareOutIcon className="size-4 shrink-0 text-muted-foreground" />
            </a>
          </li>
        ))}
      </ul>
    </PanelSection>
  )
}

function About() {
  const app = desktopApp()
  const version = app?.appVersion ?? localTelemetry()?.version
  return (
    <>
      <div className="mx-3 my-3"><AboutUpdates version={version} /></div>
      <LinkList title="Legal" links={SUPPORT_LINKS.legal} />
    </>
  )
}

function AgentPreferences() {
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      {desktopApp()?.mcp && (
        <div className="mb-4">
          <button type="button" aria-expanded={expanded} aria-controls="external-agents"
            onClick={() => setExpanded(!expanded)}
            className="surface-group ui-focus flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-fill-hover">
            <span className="flex-1">
              <span className="block text-ui font-medium">Underleaf in other apps</span>
              <span className="block text-xs text-muted-foreground">Connect Codex, Claude, Cursor or ChatGPT Work via MCP</span>
            </span>
            <CaretRightIcon className={cn("size-4 text-muted-foreground transition-transform motion-reduce:transition-none", expanded && "rotate-90")} />
          </button>
          <div id="external-agents" hidden={!expanded}>
            {expanded && <ConnectApps />}
          </div>
        </div>
      )}
      <h3 className="mb-1 px-1 text-ui font-semibold">AI in Underleaf</h3>
      <p className="mb-3 px-1 text-xs text-muted-foreground">Assistants run on this computer using your own account. Underleaf never sees your sign-in.</p>
      <AgentSettings />
    </>
  )
}

/** Accounts are for sharing, which the app does; the editor in a browser has no Account section, nor a library to make documents in. */
function settingsSections() {
  const app = desktopApp()
  return SECTIONS.filter(({ id }) => id === "account" ? app?.account : id === "documents" ? app?.library?.defaults : true)
}

/** The desktop window and browser dialog share the inspector's navigation and groups. */
function SettingsPanes({ section, onSection, title }: {
  section: SettingsSection
  onSection: (id: SettingsSection) => void
  title: ReactNode
}) {
  const sections = settingsSections()
  return (
    <Tabs value={section} onValueChange={(id) => onSection(id as SettingsSection)}
      className="min-h-0 flex-1 gap-0 bg-background">
      <div data-app-drag className="flex h-13 shrink-0 items-center justify-center border-b border-line bg-desk">
        {title}
      </div>
      <div className="mx-3 mt-3 flex shrink-0">
        <TabsList aria-label="Settings sections" variant="sliding">
          {sections.map(({ id, label }) => (
            <TabsTrigger key={id} value={id}>
              <span className="truncate">{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {sections.map(({ id }) => (
        <TabsContent key={id} value={id} className="min-h-0 select-text overflow-y-auto">
          {id === "general" && <General />}
          {id === "documents" && <NewDocumentSettings />}
          {id === "account" && <AccountSettings />}
          {id === "agents" && <div className="m-3"><AgentPreferences /></div>}
          {id === "help" && <LinkList title="Resources" links={SUPPORT_LINKS.help} />}
          {id === "about" && <About />}
        </TabsContent>
      ))}
    </Tabs>
  )
}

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
      <SettingsPanes section={section} onSection={onSection}
        title={<h1 className="text-ui font-semibold">Settings</h1>} />
    </div>
  )
}

/** Settings in a dialog, for the editor in a browser. In the desktop app they are a window (`SettingsWindow`). */
export function SettingsDialog() {
  const open = useSettingsStore((state) => state.open)
  const section = useSettingsStore((state) => state.section)
  const close = useSettingsStore((state) => state.close)
  const openSettings = useSettingsStore((state) => state.openSettings)
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent showCloseButton className="flex h-[min(560px,calc(100vh-4rem))] w-[600px] max-w-[calc(100%-2rem)] cursor-default select-none flex-col gap-0 overflow-hidden p-0 sm:max-w-[600px]">
        <SettingsPanes section={section} onSection={openSettings} title={<>
          <DialogTitle className="text-ui font-semibold">Settings</DialogTitle>
          <DialogDescription className="sr-only">Workspace, AI agents, support and app information</DialogDescription>
        </>} />
      </DialogContent>
    </Dialog>
  )
}

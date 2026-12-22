import { createFileRoute, useNavigate } from "@tanstack/react-router"

import { SettingsWindow } from "@/features/settings/settings-dialog"
import type { SettingsSection } from "@/features/settings/settings-store"

const SECTIONS: readonly SettingsSection[] = ["general", "documents", "account", "agents", "help", "about"]

export const Route = createFileRoute("/settings")({
  validateSearch: (search: Record<string, unknown>): { section: SettingsSection } => ({
    section: SECTIONS.find((id) => id === search.section) ?? "general",
  }),
  component: SettingsRoute,
})

/** The desktop app's Settings window. */
function SettingsRoute() {
  const { section } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  return <SettingsWindow section={section} onSection={(next) => { void navigate({ search: { section: next }, replace: true }) }} />
}

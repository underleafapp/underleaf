import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { SettingsPage } from "@/features/settings/settings-page"
export { dayLabel } from "@/features/settings/usage-section"

export const Route = createFileRoute("/settings")({
  validateSearch: z.object({ section: z.enum(["account", "privacy", "ai-usage", "billing", "agents"]).optional() }),
  component: SettingsRoute,
})

function SettingsRoute() {
  return <SettingsPage initialSection={Route.useSearch().section} />
}

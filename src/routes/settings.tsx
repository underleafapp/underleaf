import { createFileRoute } from "@tanstack/react-router"
import { SettingsPage } from "@/features/settings/settings-page"
export { dayLabel } from "@/features/settings/usage-section"

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
})

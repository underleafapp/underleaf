import { createFileRoute } from "@tanstack/react-router"
import { DeviceAuthorizationPage } from "@/features/agent-access/device-authorization-page"

export const Route = createFileRoute("/auth/device")({
  validateSearch: (search: Record<string, unknown>) => ({ code: typeof search.code === "string" ? search.code.slice(0, 64) : "" }),
  component: DeviceAuthorizationRoute,
})

function DeviceAuthorizationRoute() {
  const { code } = Route.useSearch()
  return <DeviceAuthorizationPage code={code} />
}

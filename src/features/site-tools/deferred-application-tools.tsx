import { lazy, Suspense } from "react"
import { canUseLocalAgentConnection, getTopLevelModelContext } from "./model-context"

const ApplicationTools = lazy(() => import("./application-tools").then((module) => ({ default: module.ApplicationTools })))

export function DeferredApplicationTools() {
  if (!getTopLevelModelContext() && !canUseLocalAgentConnection()) return null
  return <Suspense fallback={null}><ApplicationTools /></Suspense>
}

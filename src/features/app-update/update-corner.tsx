import { lazy, Suspense } from "react"

import { useAppUpdate } from "./app-update-status"

// Loaded only once there is something to show, so the editor's first load does not carry it.
const UpdateButton = lazy(() => import("./update-button").then((module) => ({ default: module.UpdateButton })))

/** The window's update control (see `UpdateButton`), nothing at all while the app is current. */
export function UpdateCorner({ className }: { className?: string }) {
  const status = useAppUpdate()
  if (status?.state !== "downloading" && status?.state !== "verifying" && status?.state !== "ready") return null
  return <Suspense fallback={null}><UpdateButton className={className} /></Suspense>
}

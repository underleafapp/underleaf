import { useState, useEffect } from "react"
import { WifiSlashIcon } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(!navigator.onLine)

  useEffect(() => {
    const handleOnline = () => setIsOffline(false)
    const handleOffline = () => setIsOffline(true)

    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)

    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [])

  if (!isOffline) return null

  return (
    <div
      className={cn(
        "flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium",
        "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-b border-amber-500/20"
      )}
    >
      <WifiSlashIcon className="size-3 shrink-0" />
      <span>You are offline — editing is available, but changes won't sync until reconnected</span>
    </div>
  )
}

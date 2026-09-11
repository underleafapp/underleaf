import type { UpdaterPort } from "./command-context.ts"

/**
 * The desktop feed is intentionally generic: the release server owns the
 * platform-specific metadata and electron-updater owns verification.
 */
export const UPDATE_FEED_URL = "https://underleaf.xyz/updates/"

export interface AutoUpdaterPort {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  setFeedURL(options: { provider: "generic"; url: string }): void
  checkForUpdates(): Promise<{ updateInfo?: { version?: string } } | null>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(): void
}

export interface AutoUpdaterLoader {
  (): Promise<AutoUpdaterPort>
}

export function createUpdaterPort(load: AutoUpdaterLoader): UpdaterPort {
  let loaded: Promise<AutoUpdaterPort> | null = null
  const get = () => {
    loaded ??= load()
    return loaded
  }

  return {
    checkForUpdates: async () => {
      const updater = await get()
      const result = await updater.checkForUpdates()
      if (!result) return null
      return { version: result.updateInfo?.version ?? null }
    },
    downloadAndInstall: async () => {
      const updater = await get()
      await updater.downloadUpdate()
      updater.quitAndInstall()
    },
  }
}

export async function configureUpdater(
  load: AutoUpdaterLoader,
  feedUrl = UPDATE_FEED_URL,
): Promise<void> {
  const updater = await load()
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = true
  updater.setFeedURL({ provider: "generic", url: feedUrl })
}

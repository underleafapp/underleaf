import { describe, expect, it, vi } from "vitest"
import { configureUpdater, createUpdaterPort, UPDATE_FEED_URL, type AutoUpdaterPort } from "./updater.ts"

function makeUpdater(): AutoUpdaterPort {
  return {
    autoDownload: true,
    autoInstallOnAppQuit: false,
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
  }
}

describe("updater service", () => {
  it("configures a manual generic feed", async () => {
    const updater = makeUpdater()
    const load = vi.fn(async () => updater)
    await configureUpdater(load)
    expect(updater.autoDownload).toBe(false)
    expect(updater.autoInstallOnAppQuit).toBe(true)
    expect(updater.setFeedURL).toHaveBeenCalledWith({ provider: "generic", url: UPDATE_FEED_URL })
  })

  it("loads once and maps update results", async () => {
    const updater = makeUpdater()
    vi.mocked(updater.checkForUpdates).mockResolvedValue({ updateInfo: { version: "2.0.0" } })
    vi.mocked(updater.downloadUpdate).mockResolvedValue(undefined)
    const load = vi.fn(async () => updater)
    const port = createUpdaterPort(load)
    await expect(port.checkForUpdates()).resolves.toEqual({ version: "2.0.0" })
    await port.downloadAndInstall()
    expect(load).toHaveBeenCalledTimes(1)
    expect(updater.quitAndInstall).toHaveBeenCalledTimes(1)
  })
})

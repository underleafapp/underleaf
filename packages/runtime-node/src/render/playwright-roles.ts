/// <reference path="./playwright-core-bundle.d.ts" />
import { registry } from "playwright-core/lib/coreBundle"

/**
 * Playwright's installer, run inside the standalone executable, which has no
 * Playwright CLI or download script on disk. `PLAYWRIGHT_BROWSERS_PATH` is set
 * by the parent before this process starts, as Playwright reads it on load.
 */
export async function runPlaywrightRole(role: "playwright-install" | "playwright-download"): Promise<void> {
  if (role === "playwright-download") {
    registry.runOopDownloadBrowserMain()
    return
  }
  // Same executables as `playwright install chromium-headless-shell`.
  const names = [...(process.platform === "win32" ? ["winldd"] : []), "chromium-headless-shell"]
  const executables = names.map(name => {
    const executable = registry.registry.findExecutable(name)
    if (!executable) throw new Error(`This Playwright build cannot install ${name}.`)
    return executable
  })
  await registry.registry.install(executables)
}

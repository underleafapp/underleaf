// @vitest-environment node
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ launch: vi.fn() }))
vi.mock("playwright", () => ({ chromium: { launch: mocks.launch } }))

import { installedHeadlessShell, launchMermaidBrowser } from "./mermaid-browser"

const browser = { version: () => "test" }
let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "underleaf-mermaid-browser-"))
  mocks.launch.mockReset()
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

async function installShell(browsersDirectory: string): Promise<string> {
  const require = createRequire(import.meta.url)
  const playwrightCore = path.dirname(createRequire(require.resolve("playwright/package.json")).resolve("playwright-core/package.json"))
  const { browsers } = JSON.parse(await readFile(path.join(playwrightCore, "browsers.json"), "utf8")) as { browsers: { name: string; revision: string }[] }
  const revision = browsers.find(item => item.name === "chromium-headless-shell")!.revision
  const installation = path.join(browsersDirectory, `chromium_headless_shell-${revision}`)
  const executable = path.join(installation, "chrome-headless-shell-test", process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell")
  await mkdir(path.dirname(executable), { recursive: true })
  await writeFile(executable, "")
  await chmod(executable, 0o755)
  await writeFile(path.join(installation, "INSTALLATION_COMPLETE"), "")
  return executable
}

describe("Mermaid browser resolution", () => {
  it("uses only an explicit executable when one is configured", async () => {
    mocks.launch.mockResolvedValue(browser)
    await expect(launchMermaidBrowser({ executablePath: "/opt/chromium", browsersDirectory: root })).resolves.toBe(browser)
    expect(mocks.launch.mock.calls).toEqual([[{ headless: true, executablePath: "/opt/chromium" }]])
  })

  it("prefers a completed headless-shell download over other browsers", async () => {
    const executable = await installShell(root)
    mocks.launch.mockResolvedValue(browser)
    await launchMermaidBrowser({ browsersDirectory: root })
    expect(mocks.launch.mock.calls).toEqual([[{ headless: true, executablePath: executable }]])
  })

  it("ignores a shell download that never completed", async () => {
    const executable = await installShell(root)
    await rm(path.join(path.dirname(path.dirname(executable)), "INSTALLATION_COMPLETE"))
    await expect(installedHeadlessShell(root)).resolves.toBeUndefined()
  })

  it("falls back from Playwright's cache to installed Chrome, then Edge", async () => {
    mocks.launch
      .mockRejectedValueOnce(new Error("Executable doesn't exist"))
      .mockRejectedValueOnce(new Error("Chromium distribution 'chrome' is not found"))
      .mockResolvedValueOnce(browser)
    await expect(launchMermaidBrowser({})).resolves.toBe(browser)
    expect(mocks.launch.mock.calls.map(([options]) => options)).toEqual([
      { headless: true },
      { headless: true, channel: "chrome" },
      { headless: true, channel: "msedge" },
    ])
  })

  it("reports a missing browser instead of downloading when no cache directory is configured", async () => {
    mocks.launch.mockRejectedValue(new Error("not installed"))
    await expect(launchMermaidBrowser({})).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
    expect(mocks.launch).toHaveBeenCalledTimes(3)
  })
})

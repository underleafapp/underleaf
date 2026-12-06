import { describe, expect, it } from "vitest"
import { installCommands, linksIn, loginCommand, runSetup, withInstallFolders } from "./agent-setup"

describe("installCommands", () => {
  const none = () => undefined
  it("uses each vendor's own installer", () => {
    expect(installCommands("claude", "darwin", { HOME: "/h" }, none)[0]?.join(" ")).toContain("claude.ai/install.sh")
    expect(installCommands("claude", "win32", {}, none)[0]?.join(" ")).toContain("install.ps1")
    expect(installCommands("antigravity", "linux", {}, none)).toHaveLength(2)
  })
  it("installs Codex with npm into the person's own folder, else Homebrew, else nothing", () => {
    expect(installCommands("codex", "darwin", { HOME: "/h" }, (c) => c === "npm" ? "/bin/npm" : undefined)).toEqual([["/bin/npm", "install", "-g", "--prefix", "/h/.local", "@openai/codex"]])
    expect(installCommands("codex", "darwin", { HOME: "/h" }, (c) => c === "brew" ? "/bin/brew" : undefined)).toEqual([["/bin/brew", "install", "codex"]])
    expect(installCommands("codex", "darwin", { HOME: "/h" }, none)).toEqual([])
  })
})

describe("sign in", () => {
  it("runs each agent's own login", () => {
    expect(loginCommand("claude", "/x/claude")).toEqual(["/x/claude", "auth", "login"])
    expect(loginCommand("codex", "/x/codex")).toEqual(["/x/codex", "login"])
    expect(loginCommand("antigravity", "/x/agy")).toEqual(["/x/agy", "acp", "--login"])
  })
  it("finds the sign-in page in output", () => {
    expect(linksIn("Open https://claude.ai/oauth/authorize?code=1&x=2. Then wait")).toEqual(["https://claude.ai/oauth/authorize?code=1&x=2"])
  })
  it("adds the install folders to PATH once", () => {
    expect(withInstallFolders({ HOME: "/h", PATH: "/usr/bin:/h/.local/bin" }, "darwin").PATH?.split(":").filter((f) => f === "/h/.local/bin")).toHaveLength(1)
  })
})

describe("runSetup", () => {
  it("fails plainly when asked to sign in to something that isn't installed", async () => {
    const events: unknown[] = []
    await runSetup({ agent: "codex", action: "login", env: {}, find: async () => undefined, resolve: async () => undefined }, (event) => events.push(event), new AbortController().signal)
    expect(events).toEqual([{ type: "done", ok: false, error: "Codex is not installed yet." }])
  })
  it("explains when Codex can't be installed", async () => {
    const events: Array<{ type: string; error?: string }> = []
    await runSetup({ agent: "codex", action: "install", platform: "linux", env: {}, find: async () => undefined, resolve: async () => undefined }, (event) => events.push(event), new AbortController().signal)
    expect(events[0]?.error).toMatch(/npm/)
  })
})

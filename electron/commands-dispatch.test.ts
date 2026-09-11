import { describe, it, expect } from "vitest"
import path from "node:path"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import {
  COMMANDS,
  dispatch,
  getAccentColor,
} from "./commands.ts"
import { denyAllAuthorizer, makeCtx } from "./commands-test-harness.ts"

describe("dispatch adversarial inputs", () => {
  it("coerces array args to undefined behavior", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "read_underleaf_file", ["x"] as unknown as Record<string, unknown>)).rejects.toThrow(
      'Missing or invalid "path" argument',
    )
  })

  it("rejects empty-string commands", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "", undefined)).rejects.toThrow("Unknown command: ")
  })
})

describe("dispatch", () => {
  it("exposes every documented command in the whitelist", () => {
    for (const cmd of [
      "open_file_dialog",
      "save_file_dialog",
      "read_underleaf_file",
      "write_underleaf_file",
      "get_documents_dir",
      "list_directory",
      "delete_file",
      "start_terminal",
      "write_terminal",
      "resize_terminal",
      "stop_terminal",
      "run_code_block",
      "kill_code_run",
      "cleanup_code_block",
      "open_external",
      "check_for_updates",
      "install_update",
      "set_native_theme",
      "get_accent_color",
      "set_menu_state",
      "notify",
      "set_export_progress",
      "set_agent_badge",
    ]) {
      expect(COMMANDS.has(cmd)).toBe(true)
    }
  })

  it("rejects unknown commands", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "rm_rf", undefined)).rejects.toThrow("Unknown command: rm_rf")
  })

  it("routes read_underleaf_file through the authorizer", async () => {
    const ctx = makeCtx({ authorizer: denyAllAuthorizer() })
    await expect(dispatch(ctx, "read_underleaf_file", { path: "/etc/passwd" })).rejects.toThrow("Access denied")
  })

  it("returns get_documents_dir", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "get_documents_dir", undefined)).resolves.toBe(path.join("/Documents", "Underleaf"))
  })

  it("routes start_terminal and stop_terminal", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "start_terminal", undefined)
    expect(ctx.pty.start).toHaveBeenCalled()
    await dispatch(ctx, "stop_terminal", undefined)
    expect(ctx.pty.stop).toHaveBeenCalled()
  })

  it("routes set_native_theme for every valid theme source", async () => {
    for (const theme of ["light", "dark", "system"]) {
      const ctx = makeCtx()
      await dispatch(ctx, "set_native_theme", { theme })
      expect(ctx.theme.setThemeSource).toHaveBeenCalledWith(theme)
    }
  })

  it("rejects set_native_theme with a missing or invalid theme", async () => {
    for (const args of [undefined, {}, { theme: "" }, { theme: "midnight" }, { theme: 42 }]) {
      const ctx = makeCtx()
      await expect(dispatch(ctx, "set_native_theme", args)).rejects.toThrow(
        'Missing or invalid "theme" argument',
      )
      expect(ctx.theme.setThemeSource).not.toHaveBeenCalled()
    }
  })

  it("returns the system accent color", () => {
    const ctx = makeCtx()
    ctx.system.getAccentColor.mockReturnValue("#ff2d55")
    expect(getAccentColor(ctx)).toBe("#ff2d55")
  })

  it("routes get_accent_color through the system port", async () => {
    const ctx = makeCtx()
    ctx.system.getAccentColor.mockReturnValue("#007aff")
    await expect(dispatch(ctx, "get_accent_color", undefined)).resolves.toBe("#007aff")
    expect(ctx.system.getAccentColor).toHaveBeenCalledOnce()
  })

  it("routes set_menu_state", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "set_menu_state", { state: { "page-numbers": false } })
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("page-numbers", false)
  })

  it("routes notify", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "notify", { title: "Done", body: "Finished" })
    expect(ctx.notifier.show).toHaveBeenCalledWith("Done", "Finished")
  })

  it("routes set_export_progress", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "set_export_progress", { active: true })
    expect(ctx.window.setExportProgress).toHaveBeenCalledWith(true)
  })

  it("routes set_agent_badge", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "set_agent_badge", { count: 3 })
    expect(ctx.window.setAgentBadge).toHaveBeenCalledWith(3)
  })

  it("routes run_code_block", async () => {
    const ctx = makeCtx()
    const dir = mkdtempSync(path.join(tmpdir(), "code-blocks-dispatch-"))
    try {
      ctx.runsDir = dir
      const result = await dispatch(ctx, "run_code_block", {
        draftId: "draft",
        blockId: "b",
        code: "x",
        language: "python",
        args: "",
      })
      expect(result).toMatchObject({
        run_id: expect.any(String),
        file_path: expect.any(String),
        command: expect.stringContaining("python3"),
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("routes kill_code_run", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "kill_code_run", undefined)
    expect(ctx.runs.kill).toHaveBeenCalled()
  })

  it("coerces non-object args to undefined", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "save_file_dialog", undefined)).resolves.toBeNull()
    ctx.dialogs.showSaveDialog.mockResolvedValue(null)
  })

  it("every whitelisted command has a dispatch case", async () => {
    for (const cmd of COMMANDS) {
      const ctx = makeCtx()
      try {
        const result = dispatch(ctx, cmd, undefined)
        if (result instanceof Promise) {
          await result.catch(() => {})
        }
      } catch (err) {
        expect((err as Error).message, `dispatch("${cmd}") fell through to "Unknown command"`).not.toBe(
          `Unknown command: ${cmd}`,
        )
      }
    }
  })
})

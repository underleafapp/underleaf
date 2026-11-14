import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { describe, expect, it } from "vitest"

function runCli(args: readonly string[], cwd: string): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const entrypoint = path.resolve(process.cwd(), "packages/cli/src/bin.ts")
    const child = spawn("bun", [entrypoint, ...args], { cwd, env: { ...process.env, UNDERLEAF_CONFIG_DIR: path.join(cwd, "private-state") }, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    const timeout = setTimeout(() => child.kill("SIGTERM"), 25_000)
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk })
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk })
    child.once("error", (error) => { clearTimeout(timeout); reject(error) })
    child.once("close", (status) => { clearTimeout(timeout); resolve({ status, stdout, stderr }) })
  })
}

describe("underleaf check --against", () => {
  it("reports each broken rule, then exits 0 once they are fixed", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-against-"))
    try {
      const documentPath = path.join(root, "paper.underleaf")
      const write = (publishing: object, content: object[]) => writeFile(documentPath, JSON.stringify({
        version: 2, schemaRevision: 2, id: "document-1", title: "Paper", content, publishing, variables: [],
        createdAt: "2026-11-15T00:00:00.000Z", updatedAt: "2026-11-15T00:00:00.000Z",
      }), "utf8")
      await writeFile(path.join(root, "spec.json"), JSON.stringify({
        id: "test-spec", name: "Test spec",
        page: { margin: { minMm: 25 } }, length: { maxAbstractWords: 3 }, integrity: { noUnresolvedReferences: true },
      }), "utf8")
      const check = (...extra: string[]) => runCli(["check", "--target", `file:${documentPath}`, "--root", root, "--json", ...extra], root)

      await write({ margin: "compact", frontMatter: { abstract: "one two three four" } }, [
        { id: "intro", type: "p", children: [{ text: "See " }, { type: "ref", target: "missing", children: [{ text: "" }] }] },
      ])
      const broken = await check("--against", "spec.json")
      expect(broken.status, broken.stdout + broken.stderr).toBe(4)
      const report = JSON.parse(broken.stdout) as { ok?: boolean; clean: boolean; diagnostics: { code: string; severity: string; path?: string[] }[] }
      expect(report.clean).toBe(false)
      expect(report.ok).toBe(false)
      expect(report.diagnostics.map((item) => item.code)).toEqual(["format-page-margin", "format-length-abstract", "reference-unresolved"])
      expect(report.diagnostics[2]!.path).toEqual(["intro"])

      await write({ margin: "normal", frontMatter: { abstract: "one two three" } }, [{ id: "intro", type: "p", children: [{ text: "Fine." }] }])
      const fixed = await check("--against", "spec.json")
      expect(fixed.status, fixed.stdout + fixed.stderr).toBe(0)
      expect(JSON.parse(fixed.stdout)).toMatchObject({ clean: true, complete: true, diagnostics: [] })

      // Without a render, rules that need one are skipped, never passed.
      const skipped = await check("--against", "generic-conference-two-column", "--no-render")
      const skippedReport = JSON.parse(skipped.stdout) as { complete: boolean; skipped: string[]; diagnostics: { code: string }[] }
      expect(skippedReport.complete).toBe(false)
      expect(skippedReport.skipped).toEqual(["length.maxPages", "integrity.noLayoutOverflow"])
      expect(skippedReport.diagnostics.filter((item) => item.code === "format-rule-skipped")).toHaveLength(2)

      const unknown = await check("--against", "no-such-spec.json")
      expect(unknown.status).not.toBe(0)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, 90_000)
})

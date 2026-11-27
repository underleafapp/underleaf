import { describe, expect, it } from "vitest"
import { COMMAND_PATHS } from "./arguments"
import { cliGuide, GUIDE_TOPICS } from "./guide"
import { cliHelp } from "./help"
import { runCli } from "./runner"

async function run(argv: readonly string[]) {
  let stdout = ""
  let stderr = ""
  const status = await runCli({ argv, createRuntime: () => { throw new Error("guide must not open a runtime") }, io: { writeStdout: (text) => { stdout += text }, writeStderr: (text) => { stderr += text }, isTTY: false } })
  return { status, stdout, stderr }
}

describe("underleaf guide", () => {
  it("prints the overview with every topic", async () => {
    const { status, stdout } = await run(["guide"])
    expect(status).toBe(0)
    for (const topic of GUIDE_TOPICS) expect(stdout).toContain(`  ${topic.id}`)
  })

  it("prints one topic by name or by --topic, and as JSON", async () => {
    expect((await run(["guide", "markdown"])).stdout).toContain("```chart")
    expect((await run(["guide", "--topic", "targets"])).stdout).toContain("--file-digest")
    const json = JSON.parse((await run(["guide", "render", "--json"])).stdout)
    expect(json).toMatchObject({ topic: "render", title: "Render and export" })
  })

  it("rejects an unknown topic with exit code 2", async () => {
    const { status, stderr } = await run(["guide", "nope"])
    expect(status).toBe(2)
    expect(stderr).toContain("install")
  })

  it("only mentions commands that exist", () => {
    const known = new Set(COMMAND_PATHS.map((parts) => parts.join(" ")))
    const text = [cliGuide(undefined).text, ...GUIDE_TOPICS.map((topic) => cliGuide(topic.id).text)].join("\n")
    for (const match of text.matchAll(/(?<![.\w/-])underleaf ([a-z]+(?: [a-z]+)?)/g)) {
      const words = match[1]!.split(" ")
      const command = known.has(words.join(" ")) ? words.join(" ") : words[0]!
      expect(known.has(command), `unknown command 'underleaf ${match[1]}'`).toBe(true)
    }
  })

  it("gives every command a one-line summary in --help", () => {
    const help = cliHelp([])
    for (const command of help.commands) expect(help.commandSummaries[command], command).toBeTruthy()
  })
})

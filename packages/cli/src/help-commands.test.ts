import { readFile } from "node:fs/promises"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { COMMAND_PATHS, commandOptionGrammar, parseArguments } from "./arguments"
import { COMMAND_DOCS, COMMAND_GROUPS } from "./help-commands"
import { cliHelp, formatCliHelp, OPTION_DETAILS } from "./help"
import { cliGuide, GUIDE_TOPICS, guideMarkdown } from "./guide"

const guideText = (topic?: string) => cliGuide(topic).text

const commands = COMMAND_PATHS.map((parts) => parts.join(" "))

/** Split an example the way a POSIX shell would, for the quoting the examples use. */
function shellWords(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3] ?? "")
}

describe("CLI help for people", () => {
  it("documents every command with a summary and an example", () => {
    for (const command of commands) {
      expect(COMMAND_DOCS[command]?.summary, command).toBeTruthy()
      expect(COMMAND_DOCS[command]?.examples.length, command).toBeGreaterThan(0)
    }
    expect(Object.keys(COMMAND_DOCS).sort()).toEqual([...commands].sort())
  })

  it("lists every command in exactly one group of the top-level help", () => {
    const grouped = COMMAND_GROUPS.flatMap((group) => group.commands)
    expect([...grouped].sort()).toEqual([...commands].sort())
  })

  it("describes every option of every command", () => {
    for (const command of commands) {
      for (const option of commandOptionGrammar(command)) expect(OPTION_DETAILS[option.name], `${command} --${option.name}`).toBeTruthy()
    }
  })

  it("only shows examples the CLI accepts", () => {
    for (const [command, doc] of Object.entries(COMMAND_DOCS)) {
      for (const example of doc.examples) {
        if (!example.startsWith("underleaf ")) continue
        const words = shellWords(example.split(" | ")[0]!).slice(1)
        if (words[0] === "--version") continue
        // The runner turns 'guide <topic>' into 'guide --topic <topic>'.
        if (words[0] === "guide" && words[1] && !words[1].startsWith("-")) words.splice(1, 1, "--topic", words[1])
        const parsed = parseArguments(words)
        expect(parsed.command.join(" "), example).toBe(command)
      }
    }
  })

  it("points each command at a guide topic that exists", () => {
    const topics = new Set(GUIDE_TOPICS.map((topic) => topic.id))
    for (const [command, doc] of Object.entries(COMMAND_DOCS)) if (doc.guide) expect(topics.has(doc.guide), command).toBe(true)
  })

  it("formats command, group and top-level help as text", () => {
    expect(formatCliHelp(cliHelp([]))).toContain("History and rollback:")
    const group = formatCliHelp(cliHelp(["history"]))
    expect(group).toContain("Usage: underleaf history <command> [options]")
    expect(group).toContain("history restore")
    const render = formatCliHelp(cliHelp(["render"]))
    expect(render).toContain("Examples:")
    expect(render).toContain("More: underleaf guide render")
    expect(formatCliHelp(cliHelp(["mcp", "serve"]))).toContain("--tools <value>")
  })
})

describe("underleaf guide text", () => {
  it("has unique topics and prints every one with 'all'", () => {
    expect(new Set(GUIDE_TOPICS.map((topic) => topic.id)).size).toBe(GUIDE_TOPICS.length)
    const all = guideText("all")
    for (const topic of GUIDE_TOPICS) expect(all).toContain(topic.title)
    expect(guideText()).toContain("quickstart")
  })

  it("keeps docs/underleaf-cli-guide.md in sync (bun scripts/generate-cli-guide.ts)", async () => {
    const file = await readFile(path.join(import.meta.dirname, "../../../docs/underleaf-cli-guide.md"), "utf8")
    expect(file).toBe(guideMarkdown())
  })
})

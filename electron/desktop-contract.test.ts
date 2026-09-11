import { describe, expect, it } from "vitest"
import {
  DESKTOP_COMMANDS,
  DESKTOP_COMMAND_CONTRACT,
  DESKTOP_EVENT_CHANNELS,
  DESKTOP_EVENT_CONTRACT,
  parseDesktopCommandArgs,
  parseDesktopCommandResult,
  parseDesktopEventPayload,
} from "../src/lib/desktop-contract.ts"
import { commandRegistry } from "./commands.ts"

describe("desktop IPC contract", () => {
  it("keeps the capability registry and command schema in lockstep", () => {
    expect(Object.keys(commandRegistry).sort()).toEqual([...DESKTOP_COMMANDS].sort())
    expect(Object.keys(DESKTOP_COMMAND_CONTRACT).sort()).toEqual([...DESKTOP_COMMANDS].sort())
  })

  it("has a schema for every renderer event channel", () => {
    expect(Object.keys(DESKTOP_EVENT_CONTRACT).sort()).toEqual([...DESKTOP_EVENT_CHANNELS].sort())
  })

  it("rejects malformed arguments before a handler can receive them", () => {
    expect(() => parseDesktopCommandArgs("read_underleaf_file", ["/tmp/file"])).toThrow(
      'Missing or invalid "path" argument',
    )
    expect(() => parseDesktopCommandArgs("set_agent_badge", { count: -1 })).toThrow(
      'Invalid arguments for "set_agent_badge"',
    )
  })

  it("types and validates command results and event payloads", () => {
    expect(parseDesktopCommandResult("get_documents_dir", "/Documents/Underleaf")).toBe(
      "/Documents/Underleaf",
    )
    expect(parseDesktopEventPayload("run-output", { run_id: "run-1", data: "aGk=" })).toEqual({
      run_id: "run-1",
      data: "aGk=",
    })
    expect(() => parseDesktopEventPayload("run-output", { run_id: "run-1" })).toThrow(
      'Invalid payload for "run-output"',
    )
  })
})

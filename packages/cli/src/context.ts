import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import type { OperationActor } from "@underleaf/application-core/documents"
import type { ParsedArguments } from "./arguments"

export interface CliIO {
  writeStdout(text: string): void
  writeStderr(text: string): void
  isTTY: boolean
}

export interface CliCommandContext {
  runtime: UnderleafAgentRuntime
  actor: OperationActor
  io: CliIO
  args: ParsedArguments
  signal?: AbortSignal
}

export type CliCommandHandler = (context: CliCommandContext) => Promise<unknown>

export function actorForCli(runtime: UnderleafAgentRuntime): OperationActor {
  return {
    ...runtime.actor,
    source: "cli",
  }
}

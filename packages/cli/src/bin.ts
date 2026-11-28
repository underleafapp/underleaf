#!/usr/bin/env node
import { runCli } from "./runner"

void runCli().then((status) => {
  process.exitCode = status
}).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "The command failed unexpectedly."
  process.stderr.write(`${message}\n`)
  process.exitCode = 5
})

export interface RunResultArtifact {
  name: string
  dataUrl: string
}

export interface RunResultPayload {
  run_id: string
  language?: string
  exitCode: number | null
  timedOut: boolean
  stdout: string
  stderr: string
  durationMs: number
  artifacts: RunResultArtifact[]
}

export interface RunState {
  draftId: string
  blockId: string
  runId: string
  command: string
  status: "running" | "done"
  result?: RunResultPayload
}

export function parseRunResult(payload: unknown): RunResultPayload | null {
  if (payload === null || typeof payload !== "object") return null
  const raw = payload as Record<string, unknown>
  if (typeof raw.run_id !== "string") return null
  if (raw.exitCode !== null && typeof raw.exitCode !== "number") return null
  if (typeof raw.timedOut !== "boolean") return null
  if (typeof raw.stdout !== "string" || typeof raw.stderr !== "string") return null
  if (typeof raw.durationMs !== "number") return null
  if (!Array.isArray(raw.artifacts)) return null
  const artifacts: RunResultArtifact[] = []
  for (const entry of raw.artifacts) {
    if (entry === null || typeof entry !== "object") return null
    const item = entry as Record<string, unknown>
    if (typeof item.name !== "string" || typeof item.dataUrl !== "string") return null
    artifacts.push({ name: item.name, dataUrl: item.dataUrl })
  }
  return {
    run_id: raw.run_id,
    language: typeof raw.language === "string" ? raw.language : undefined,
    exitCode: raw.exitCode,
    timedOut: raw.timedOut,
    stdout: raw.stdout,
    stderr: raw.stderr,
    durationMs: raw.durationMs,
    artifacts,
  }
}

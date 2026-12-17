/** Product limits shared by runtime adapters. Secrets and bindings stay out. */
export const DOCUMENT_POLICY = {
  maxTitleCharacters: 500,
  maxNodes: 100_000,
  maxDepth: 100,
  // Reserve transport/envelope space within the 20 MiB request limit.
  maxDataBytes: 19 * 1024 * 1024,
  maxRequestBytes: 20 * 1024 * 1024,
} as const

export const AGENT_POLICY = {
  maxAttachmentsPerTurn: 10,
  maxAttachmentBytes: 8 * 1024 * 1024,
  maxMessageCharacters: 100_000,
} as const

export const UPLOAD_POLICY = {
  defaultTimeoutMs: 60_000,
  maxAttachmentBytes: AGENT_POLICY.maxAttachmentBytes,
} as const

export type AppEnvironment = "development" | "preview" | "production" | "test" | `staging-${string}`

export function parseAppEnvironment(value: unknown): AppEnvironment {
  const normalized = typeof value === "string" ? value.trim() : ""
  if (!normalized) return "development"
  if (
    normalized === "development" || normalized === "preview" || normalized === "production" ||
    normalized === "test" || normalized.startsWith("staging-")
  ) return normalized as AppEnvironment
  throw new Error(`Unsupported APP_ENV: ${normalized}`)
}

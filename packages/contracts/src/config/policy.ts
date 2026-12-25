/** Product limits shared by runtime adapters. Secrets and bindings stay out. */
export const DOCUMENT_POLICY = {
  maxTitleCharacters: 500,
  maxNodes: 100_000,
  maxDepth: 100,
  // Reserve transport/envelope space within the 20 MiB request limit.
  maxDataBytes: 19 * 1024 * 1024,
} as const

/**
 * Compatibility facade for agent model services.
 *
 * Existing worker imports stay stable while provider-neutral contracts,
 * selection policy, transports, and verification evolve independently.
 */
export * from "./model-types"
export * from "./model-errors"
export * from "./model-selection"
export * from "./candidate-policy"
export * from "./capability-registry"
export * from "./reasoning"
export * from "./timeouts"
export * from "./providers/messages"
export { streamOpenAI } from "./providers/openai"
export { streamGemini } from "./providers/gemini"
export * from "./verification"

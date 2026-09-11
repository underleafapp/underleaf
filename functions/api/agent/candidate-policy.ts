import type { Env } from "./types"
import { normalizeAgentModelError } from "./model-errors"
import { getApiKeys, getDefaultModel, resolveAgentModel } from "./model-selection"
import type { AgentModelResolution } from "./model-types"

export type ModelCandidate = Extract<AgentModelResolution, { ok: true }>

/** Candidate assembly is independent from transports and stream lifecycle. */
export class ModelCandidatePolicy {
  resolve(modelPreference: string, userPlan: string, env: Env): ModelCandidate[] {
    const primary = resolveAgentModel(modelPreference, userPlan, env)
    if (!primary.ok) return []
    if (userPlan !== "free" || modelPreference !== "auto") return [primary]

    const candidates: ModelCandidate[] = [primary]
    const fallbackKeys = getApiKeys(env, "gemini")
    if (primary.provider !== "gemini" && fallbackKeys.length > 0) {
      candidates.push({
        ok: true,
        provider: "gemini",
        modelName: getDefaultModel("gemini", false, env),
        apiKeys: fallbackKeys,
      })
    }
    return candidates
  }

  /** Only transient model failures should advance to the next candidate. */
  isRetryEligible(error: unknown): boolean {
    return normalizeAgentModelError(error).retryable
  }
}

const defaultPolicy = new ModelCandidatePolicy()

export function resolveAgentModelCandidates(modelPreference: string, userPlan: string, env: Env): ModelCandidate[] {
  return defaultPolicy.resolve(modelPreference, userPlan, env)
}

export function shouldRetryModelCandidate(error: unknown): boolean {
  return defaultPolicy.isRetryEligible(error)
}

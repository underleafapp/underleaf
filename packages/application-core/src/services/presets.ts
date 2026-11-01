import { OPERATION_ENVELOPE_SCHEMA, AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import type { OperationResult } from "@underleaf/contracts/agent/results"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import type { OperationActor } from "../ports/documents"
import type { DocumentOperationService } from "./operations"
import { ApplicationServiceError } from "./errors"
import { PUBLISHING_TEMPLATES } from "@underleaf/document-core/publishing-templates"

export const PUBLISHING_PRESETS = [
  { id: "compact", label: "Compact margins", description: "Use compact page margins.", publishing: { margin: "compact" } },
  { id: "normal", label: "Normal margins", description: "Use the standard page margins.", publishing: { margin: "normal" } },
  { id: "wide", label: "Wide margins", description: "Use wide page margins.", publishing: { margin: "wide" } },
  ...PUBLISHING_TEMPLATES,
] as const

export type PublishingPresetId = (typeof PUBLISHING_PRESETS)[number]["id"]

export async function applyPublishingPreset(
  operations: Pick<DocumentOperationService, "apply">,
  request: {
    target: DocumentTarget
    presetId: string
    expectedRevision: RevisionExpectation
    operationId: string
  },
  actor: OperationActor,
  signal?: AbortSignal,
): Promise<OperationResult> {
  const preset = PUBLISHING_PRESETS.find(({ id }) => id === request.presetId)
  if (!preset) throw new ApplicationServiceError("INVALID_INPUT", `Unknown publishing preset '${request.presetId}'.`)
  if (request.target.kind === "live") throw new ApplicationServiceError("WRONG_TARGET", "Publishing presets require a cloud or local document target.")
  const envelope = OPERATION_ENVELOPE_SCHEMA.safeParse({
    apiVersion: AGENT_API_VERSION,
    operationId: request.operationId,
    target: request.target,
    expectedRevision: request.expectedRevision,
    operations: [{ name: "setPublishing", args: { publishing: preset.publishing } }],
  })
  if (!envelope.success) throw new ApplicationServiceError("INVALID_INPUT", envelope.error.issues[0]?.message ?? "Invalid publishing preset request.")
  return operations.apply(envelope.data, actor, signal)
}

import { OPERATION_ENVELOPE_SCHEMA, AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import type { OperationResult } from "@underleaf/contracts/agent/results"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import { BUILT_IN_STYLES, builtInStyleById, currentBuiltInStyle, RETIRED_STYLE_PAGE_LAYOUTS, stylePublishingPatch, type StyleDefinition } from "@underleaf/document-core/style"
import type { OperationActor } from "../ports/documents"
import type { DocumentOperationService } from "./operations"
import { ApplicationServiceError } from "./errors"

const MARGIN_PRESETS = [
  { id: "compact", label: "Compact margins", description: "Use compact page margins.", publishing: { margin: "compact" } },
  { id: "normal", label: "Normal margins", description: "Use the standard page margins.", publishing: { margin: "normal" } },
  { id: "wide", label: "Wide margins", description: "Use wide page margins.", publishing: { margin: "wide" } },
] as const

/** Old page-template ids, now the built-in styles that replaced them. */
const RETIRED_PRESET_IDS: Readonly<Record<string, string>> = { article: "classic" }

/**
 * Layout recipes that used to be offered as styles. People set columns,
 * chapter breaks and spacing as page controls instead, so these are not
 * listed, but an agent (or an old script) that names one still gets it.
 */
const RETIRED_LAYOUT_STYLES: ReadonlySet<string> = new Set(["conference", "thesis", "manuscript"])

/**
 * Margin presets plus every built-in style. A style sets the look (fonts,
 * text size, line spacing, color); page layout stays with the document.
 */
export const PUBLISHING_PRESETS: readonly { id: string; label: string; description: string; publishing: Record<string, unknown> }[] = [
  ...MARGIN_PRESETS,
  ...BUILT_IN_STYLES.map((style) => ({
    id: style.id.slice("builtin:".length),
    label: style.name,
    description: style.description,
    publishing: stylePublishingPatch(style.values, { id: style.id, name: style.name }),
  })),
]

export type PublishingPresetId = string

/** Finds a saved style (`user:<id>`) for `applyPublishingPreset`; absent where there is no library. */
export type SavedStyleResolver = (id: string) => Promise<(StyleDefinition & { revision?: string }) | undefined>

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
  resolveSavedStyle?: SavedStyleResolver,
): Promise<OperationResult> {
  const id = RETIRED_PRESET_IDS[request.presetId] ?? request.presetId
  let publishing = PUBLISHING_PRESETS.find((preset) => preset.id === id)?.publishing
  if (!publishing) {
    const builtIn = currentBuiltInStyle(id) ?? (RETIRED_LAYOUT_STYLES.has(id) ? builtInStyleById(id) : undefined)
    const saved = !builtIn && id.startsWith("user:") ? await resolveSavedStyle?.(id) : undefined
    const style = builtIn ?? saved
    if (style) publishing = {
      ...stylePublishingPatch(style.values, { id: style.id, name: style.name, ...(saved?.revision ? { revision: saved.revision } : {}) }),
      // A retired layout recipe named on purpose still sets the page as it used to.
      ...(builtIn && RETIRED_LAYOUT_STYLES.has(id) ? RETIRED_STYLE_PAGE_LAYOUTS[id] : {}),
    }
  }
  if (!publishing) throw new ApplicationServiceError("INVALID_INPUT", `Unknown preset or style '${request.presetId}'. List them with 'underleaf presets list'.`)
  const envelope = OPERATION_ENVELOPE_SCHEMA.safeParse({
    apiVersion: AGENT_API_VERSION,
    operationId: request.operationId,
    target: request.target,
    expectedRevision: request.expectedRevision,
    operations: [{ name: "setPublishing", args: { publishing } }],
  })
  if (!envelope.success) throw new ApplicationServiceError("INVALID_INPUT", envelope.error.issues[0]?.message ?? "Invalid publishing preset request.")
  return operations.apply(envelope.data, actor, signal)
}

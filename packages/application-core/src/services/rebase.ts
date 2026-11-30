import { applyNativeDocumentOperations, type NativeDocumentState } from "@underleaf/document-core/operations"
import { canonicalJson } from "@underleaf/document-core/digest"
import type { NativeOperationRequest } from "@underleaf/contracts/agent/operations"
import type { OperationExpander } from "../ports/markdown"

/**
 * A write made against revision B while the file has moved on to C (the person kept typing in
 * the editor) is applied only when that is provably what the writer meant, never by guessing:
 *
 * 1. The batch runs on B, the document the writer saw: that result is what they asked for.
 * 2. What the writer changed (B → B') and what everyone else changed (B → C) must not touch the
 *    same top-level block, the same publishing setting, the title or the variables.
 * 3. The batch runs again on C, and every block and setting it changed must come out identical
 *    to B', everything the others changed must be left as they left it, and the blocks both
 *    versions share must keep their order.
 *
 * Only then is the batch committed against C. Anything else is a conflict that names the blocks.
 */

type Json = Record<string, unknown>

export interface Rebased { ok: true; keptBlocks: number }
export interface RebaseConflict { ok: false; message: string; blocks: string[]; settings: string[] }

interface Footprint { blocks: Set<string>; settings: Set<string> }

const idOf = (node: unknown): string | undefined => (typeof node === "object" && node !== null && typeof (node as Json).id === "string" ? (node as Json).id as string : undefined)

function blockMap(state: NativeDocumentState): Map<string, string> {
  const map = new Map<string, string>()
  for (const node of state.content) { const id = idOf(node); if (id) map.set(id, canonicalJson(node)) }
  return map
}

function settings(state: NativeDocumentState): Map<string, string> {
  const map = new Map<string, string>()
  for (const [key, value] of Object.entries(state.publishing as Json)) map.set(`publishing.${key}`, canonicalJson(value ?? null))
  map.set("title", canonicalJson(state.title))
  map.set("variables", canonicalJson(state.variables ?? []))
  return map
}

/** Every top-level block and setting that differs between two states (added, removed or changed). */
function footprint(from: NativeDocumentState, to: NativeDocumentState): Footprint {
  const blocks = new Set<string>(), keys = new Set<string>()
  const [a, b] = [blockMap(from), blockMap(to)]
  for (const id of new Set([...a.keys(), ...b.keys()])) if (a.get(id) !== b.get(id)) blocks.add(id)
  const [x, y] = [settings(from), settings(to)]
  for (const key of new Set([...x.keys(), ...y.keys()])) if (x.get(key) !== y.get(key)) keys.add(key)
  return { blocks, settings: keys }
}

function stage(state: NativeDocumentState, operations: readonly NativeOperationRequest[], operationId: string, expand: OperationExpander | undefined) {
  return Promise.resolve(expand && operations.some((operation) => ["insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing"].includes(operation.name))
    ? expand(state, operations, operationId)
    : { ok: true as const, operations: [...operations], diagnostics: [], sourceIndexes: operations.map((_, index) => index) })
    .then((expanded) => {
      if (!expanded.ok) return { ok: false as const, error: expanded.error }
      const applied = applyNativeDocumentOperations(state, expanded.operations as never)
      return applied.success ? { ok: true as const, state: applied.state } : { ok: false as const, error: applied.error }
    })
}

const order = (state: NativeDocumentState, keep: ReadonlySet<string>) => state.content.map(idOf).filter((id): id is string => id !== undefined && keep.has(id))

export async function rebaseBatch(
  base: NativeDocumentState,
  current: NativeDocumentState,
  operations: readonly NativeOperationRequest[],
  operationId: string,
  expand: OperationExpander | undefined,
): Promise<Rebased | RebaseConflict> {
  const conflict = (message: string, blocks: Iterable<string> = [], keys: Iterable<string> = []): RebaseConflict => ({ ok: false, message, blocks: [...blocks], settings: [...keys] })
  const intended = await stage(base, operations, operationId, expand)
  // Invalid against what the writer saw: the normal error path reports it against the current file.
  if (!intended.ok) return conflict(`The batch does not apply to the revision it was written against: ${intended.error}`)
  const mine = footprint(base, intended.state)
  const theirs = footprint(base, current)
  const blocks = [...mine.blocks].filter((id) => theirs.blocks.has(id))
  const keys = [...mine.settings].filter((key) => theirs.settings.has(key))
  if (blocks.length || keys.length) return conflict("Someone else changed the same blocks or settings since your revision.", blocks, keys)

  const replayed = await stage(current, operations, operationId, expand)
  if (!replayed.ok) return conflict(`The batch no longer applies to the current document: ${replayed.error}`)
  const [want, got, now] = [blockMap(intended.state), blockMap(replayed.state), blockMap(current)]
  const differs = [...mine.blocks].filter((id) => want.get(id) !== got.get(id))
  const disturbed = [...theirs.blocks].filter((id) => now.get(id) !== got.get(id))
  if (differs.length || disturbed.length) return conflict("On the current document the batch would change different blocks than on your revision.", [...differs, ...disturbed])
  const [wantSettings, gotSettings, nowSettings] = [settings(intended.state), settings(replayed.state), settings(current)]
  const settingDiffers = [...mine.settings].filter((key) => wantSettings.get(key) !== gotSettings.get(key))
  const settingDisturbed = [...theirs.settings].filter((key) => nowSettings.get(key) !== gotSettings.get(key))
  if (settingDiffers.length || settingDisturbed.length) return conflict("On the current document the batch would change settings differently than on your revision.", [], [...settingDiffers, ...settingDisturbed])
  // A block both results share must sit in the same order in both.
  const shared = new Set([...want.keys()].filter((id) => got.has(id)))
  if (canonicalJson(order(intended.state, shared)) !== canonicalJson(order(replayed.state, shared))) return conflict("On the current document the batch would put blocks in a different order than on your revision.")
  return { ok: true, keptBlocks: theirs.blocks.size + theirs.settings.size }
}

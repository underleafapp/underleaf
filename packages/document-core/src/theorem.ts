import { z } from "zod"
import modelConstants from "./model-constants.json"

/**
 * Theorem-like blocks (amsthm): a container whose children are blocks.
 *
 * Numbering follows amsthm's usual setup, and the print renderer and
 * `numbering.ts` both implement it:
 * - theorem, lemma, proposition and corollary share ONE counter, so a lemma
 *   after Theorem 2 is Lemma 3;
 * - definition, remark and example each have their own counter;
 * - proof is unnumbered and cannot be referenced.
 * Counters run through the whole document (they do not reset per section).
 */
export type TheoremKind = "theorem" | "lemma" | "proposition" | "corollary" | "definition" | "remark" | "example" | "proof"
export const THEOREM_KINDS = modelConstants.theoremKinds as unknown as readonly [TheoremKind, ...TheoremKind[]]

export const THEOREM_NODE_DATA_SCHEMA = z.object({
  kind: z.enum(THEOREM_KINDS),
  /** Shown in parentheses after the number ("Theorem 2 (Main result)."); for a proof it replaces the word "Proof". */
  title: z.string().max(300).optional(),
}).passthrough()

export type TheoremCounter = "theorem" | "definition" | "remark" | "example"

/** Which counter a kind advances; proofs have none. */
export const THEOREM_COUNTERS: Readonly<Record<Exclude<TheoremKind, "proof">, TheoremCounter>> = Object.freeze({
  theorem: "theorem", lemma: "theorem", proposition: "theorem", corollary: "theorem",
  definition: "definition", remark: "remark", example: "example",
})

/** The word printed before the number, and used as the ref supplement. */
export const THEOREM_NAMES: Readonly<Record<TheoremKind, string>> = Object.freeze({
  theorem: "Theorem", lemma: "Lemma", proposition: "Proposition", corollary: "Corollary",
  definition: "Definition", remark: "Remark", example: "Example", proof: "Proof",
})

/** Theorem, lemma, proposition and corollary set their body in italics; the rest stay upright. */
export const THEOREM_ITALIC_KINDS: ReadonlySet<TheoremKind> = new Set<TheoremKind>(["theorem", "lemma", "proposition", "corollary"])

export function isTheoremKind(value: unknown): value is TheoremKind {
  return typeof value === "string" && (THEOREM_KINDS as readonly string[]).includes(value)
}

/** The kind of a `theorem` node; unknown values read as "theorem" so a malformed node still renders. */
export function theoremKindOf(node: { kind?: unknown }): TheoremKind {
  return isTheoremKind(node.kind) ? node.kind : "theorem"
}

import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS } from "./schema"

// Agents set block properties through either engine: the TypeScript property schemas here
// and the Rust `field_kind` in crates/underleaf-document/src/extended.rs must accept the same
// fields. A field added on one side only is rejected by the other.
const SRC = join(import.meta.dirname, "../../../crates/underleaf-document/src")
const RUST = readFileSync(join(SRC, "extended.rs"), "utf8")
const SCHEMA_RS = readFileSync(join(SRC, "schema.rs"), "utf8")

function fnBody(name: string, source = RUST): string {
  const start = source.search(new RegExp(`\\bfn ${name}\\(`))
  if (start < 0) return ""
  const next = source.slice(start + 1).search(/\n(?:pub )?fn /)
  return source.slice(start, next < 0 ? undefined : start + 1 + next)
}

/** The source of every arm of `field_kind` that names this node type, plus the helpers it calls. */
function rustArm(type: string): string {
  const body = fnBody("field_kind")
  const arms = body.split(/\n(?=        "[\w"| ]+" =>)/)
  const arm = arms.find((a) => new RegExp(`^\\s*(?:"[\\w]+" \\| )*"${type}"(?: \\| "[\\w]+")* =>`).test(a)) ?? ""
  const helpers = [...arm.matchAll(/\b(text_block|list_field|cell_field|media_field)\(/g)].map((m) => fnBody(m[1]))
  if (arm.includes("entry_field(")) helpers.push(fnBody("entry_field", SCHEMA_RS))
  return [arm, ...helpers].join("\n")
}

describe("block property fields agree between TypeScript and Rust", () => {
  for (const [type, fields] of Object.entries(NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS)) {
    it(type, () => {
      const arm = rustArm(type)
      expect(arm, `extended.rs field_kind has no arm for "${type}"`).not.toBe("")
      const missing = Object.keys(fields).filter((field) => !arm.includes(`"${field}"`))
      expect(missing, `fields of "${type}" that extended.rs field_kind does not accept`).toEqual([])
    })
  }
})

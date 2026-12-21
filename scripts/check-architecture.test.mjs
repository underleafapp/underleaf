import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  extractImports,
  findCycles,
  FORBIDDEN_IMPORT_RULES,
  maskComments,
  reportAgainstBaseline,
  scanSourcePolicyViolations,
} from "./check-architecture.mjs"

describe("architecture import parsing", () => {
  it("marks type-only edges so runtime cycle checks can ignore them", () => {
    assert.deepEqual(extractImports([
      'import type { User } from "./auth"',
      'import { getSession } from "./session"',
      'export type { Session } from "./types"',
    ].join("\n")), [
      { specifier: "./auth", typeOnly: true },
      { specifier: "./session", typeOnly: false },
      { specifier: "./types", typeOnly: true },
    ])
  })
})

describe("architecture cycle detection", () => {
  it("reports each cycle once with a deterministic path", () => {
    const graph = new Map([
      ["a", ["b"]],
      ["b", ["a", "c"]],
      ["c", ["d"]],
      ["d", ["c"]],
    ])
    assert.deepEqual(findCycles(graph), [["a", "b"], ["c", "d"]])
  })

  it("does not mistake an acyclic graph for a cycle", () => {
    assert.deepEqual(findCycles(new Map([["a", ["b"]], ["b", []]])), [])
  })
})

describe("runtime-neutral contract boundaries", () => {
  it("keeps contracts independent from runtime and legacy layers", () => {
    const rule = FORBIDDEN_IMPORT_RULES.find((entry) => entry.from === "src/contracts")
    assert.ok(rule)
    assert.deepEqual(rule.to, [
      "src/components",
      "src/routes",
      "src/hooks",
      "src/editor",
      "src/lib",
      "src/types",
    ])
  })
})

describe("source glue policies", () => {
  it("masks comments without changing source line positions", () => {
    const source = [
      "// fetch('/ignored')",
      "/* getApiUrl('/ignored') */",
      "const value = fetch('/api')",
    ].join("\n")
    assert.equal(maskComments(source).split("\n")[0].trim(), "")
    assert.equal(maskComments(source).split("\n")[1].trim(), "")
    assert.equal(maskComments(source).split("\n")[2], "const value = fetch('/api')")
    assert.deepEqual(scanSourcePolicyViolations("src/legacy-transport.ts", source), [
      { file: "src/legacy-transport.ts", line: 3, rule: "browser-raw-fetch" },
    ])
  })

  it("allows approved browser adapters and excludes generated sources", () => {
    const browserSource = "const value = fetch(getApiUrl('/api'))"
    assert.deepEqual(scanSourcePolicyViolations("src/lib/api-client.ts", browserSource), [])
    assert.deepEqual(scanSourcePolicyViolations("src/routeTree.gen.ts", browserSource), [])
    assert.deepEqual(scanSourcePolicyViolations("src/test/settings-test-harness.tsx", browserSource), [])
  })

})

describe("design and UI policies", () => {
  it("forbids all-caps transforms in UI source", () => {
    assert.deepEqual(scanSourcePolicyViolations("src/components/x.tsx", '<p className="text-xs uppercase">a</p>').map((v) => v.rule), ["ui-all-caps"])
    assert.deepEqual(scanSourcePolicyViolations("src/components/x.tsx", 'const s = { textTransform: "none" }; const t = "text-transform: uppercase"').map((v) => v.rule), ["ui-all-caps"])
    assert.deepEqual(scanSourcePolicyViolations("src/components/x.tsx", '<p className="normal-case">uppercase-ish id</p>'), [])
  })

  it("allows only Hugeicons icons", () => {
    for (const pkg of ["@phosphor-icons/react", "lucide-react", "react-icons/fa", "@heroicons/react/24/solid", "@radix-ui/react-icons", "@tabler/icons-react"]) {
      assert.deepEqual(scanSourcePolicyViolations("src/components/x.tsx", `import { A } from "${pkg}"`).map((v) => v.rule), ["legacy-lucide-import"], pkg)
    }
    assert.deepEqual(scanSourcePolicyViolations("src/components/x.tsx", 'import { A } from "@hugeicons/react"'), [])
  })

  it("counts hand-written shadows in app UI", () => {
    assert.deepEqual(scanSourcePolicyViolations("src/components/x.tsx", '<div className="shadow-[0_1px_2px_black] shadow-sm" />').map((v) => v.rule), ["design-handwritten-shadow"])
  })
})

describe("source glue ratchets", () => {
  const cleanReport = (sourcePolicyViolations) => ({
    moduleSizes: {},
    cycles: [],
    forbiddenImports: [],
    sourcePolicyViolations,
    packageFamilies: [],
  })

  it("permits line movement while preserving the checked-in per-file count", () => {
    const comparison = reportAgainstBaseline(cleanReport([
      { file: "src/legacy-transport.ts", line: 99, rule: "browser-raw-fetch" },
    ]), {
      defaultMaxLines: 500,
      sourcePolicyCounts: { "src/legacy-transport.ts": { "browser-raw-fetch": 1 } },
    })
    assert.equal(comparison.passed, true)
    assert.deepEqual(comparison.sourcePolicyRatchetViolations, [])
  })

  it("fails new files and increases in existing files", () => {
    const comparison = reportAgainstBaseline(cleanReport([
      { file: "src/legacy-transport.ts", line: 1, rule: "browser-raw-fetch" },
      { file: "src/legacy-transport.ts", line: 2, rule: "browser-raw-fetch" },
      { file: "src/new-transport.ts", line: 1, rule: "browser-get-api-url" },
    ]), {
      defaultMaxLines: 500,
      sourcePolicyCounts: { "src/legacy-transport.ts": { "browser-raw-fetch": 1 } },
    })
    assert.equal(comparison.passed, false)
    assert.deepEqual(comparison.sourcePolicyRatchetViolations, [
      "src/legacy-transport.ts added 1 browser-raw-fetch violation (1 -> 2)",
      "src/new-transport.ts has 1 new browser-get-api-url violation",
    ])
  })
})

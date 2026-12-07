// Writes a history folder with the TypeScript store, for the Rust store to read:
//   bun crates/underleaf-store/tests/gen-history-fixture.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { recordLocalVersion } from "../../../packages/runtime-node/src/history/local-store"

const dir = new URL("fixtures/ts", import.meta.url).pathname
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const file = path.join(dir, "doc.underleaf")
const bytes = (n: number) => new TextEncoder().encode(JSON.stringify({ version: 2, n }, null, 2) + "\n")
const t = (minutes: number) => new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 678) + minutes * 60_000)
writeFileSync(file, bytes(3))
await recordLocalVersion(file, { bytes: bytes(1), author: { type: "agent", name: "Claude" }, summary: "Wrote the intro", operationId: "op-1", now: t(0) })
await recordLocalVersion(file, { bytes: bytes(2), author: { type: "person" }, summary: "Edited in the editor", coalesce: true, now: t(1) })
await recordLocalVersion(file, { bytes: bytes(3), author: { type: "person" }, summary: "Edited in the editor", coalesce: true, now: t(2) })
await recordLocalVersion(file, { bytes: bytes(3), author: { type: "person" }, summary: "Checkpoint", label: "first draft", now: t(30) })
console.log("ok")

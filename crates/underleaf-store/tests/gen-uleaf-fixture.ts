// Packs a sample document with the TypeScript library, for the Rust store to unpack:
//   bun crates/underleaf-store/tests/gen-uleaf-fixture.ts
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { packUleaf } from "../../../packages/runtime-node/src/library/uleaf"

const work = "/tmp/uleaf-fixture"
rmSync(work, { recursive: true, force: true })
mkdirSync(path.join(work, "Paper.assets"), { recursive: true })
copyFileSync(new URL("../../underleaf-typst/samples/paper.underleaf", import.meta.url).pathname, path.join(work, "Paper.underleaf"))
writeFileSync(path.join(work, "Paper.assets", "figure.png"), new Uint8Array([137, 80, 78, 71, 1, 2, 3]))
const { bytes, fileName } = await packUleaf(path.join(work, "Paper.underleaf"))
writeFileSync(new URL("fixtures/paper.uleaf", import.meta.url), bytes)
console.log(fileName, bytes.length)

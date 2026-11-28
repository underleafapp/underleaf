import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import JSZip from "jszip"
import { createBlankDocument } from "@underleaf/document-core/create"
import { packUleaf, unpackUleaf, uleafFileName, writeImportedDocument } from "./uleaf"

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), "underleaf-uleaf-")) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

const blank = (title: string) => createBlankDocument(title, { id: "11111111-1111-4111-8111-111111111111", createdAt: "2026-11-23T00:00:00.000Z" })

describe(".uleaf files", () => {
  it("names exports after the title, safely", () => {
    expect(uleafFileName("Thesis: draft 2/3")).toBe("Thesis draft 23.uleaf")
    expect(uleafFileName("   ")).toBe("Untitled.uleaf")
  })

  it("reads a plain .underleaf JSON document as a copy with a new id", async () => {
    const unpacked = await unpackUleaf(new TextEncoder().encode(JSON.stringify(blank("Plain"))))
    expect(unpacked.document.title).toBe("Plain")
    expect(unpacked.document.id).not.toBe("11111111-1111-4111-8111-111111111111")
    expect(unpacked.assets.size).toBe(0)
  })

  it("round-trips a document without images", async () => {
    const file = path.join(root, "a.underleaf")
    await writeFile(file, JSON.stringify(blank("Round trip")))
    const packed = await packUleaf(file)
    const unpacked = await unpackUleaf(packed.bytes)
    const target = path.join(root, "b.underleaf")
    await writeImportedDocument(target, unpacked)
    expect(JSON.parse(await readFile(target, "utf8")).title).toBe("Round trip")
  })

  it("rejects other zips, damaged documents, newer versions and unsafe image names", async () => {
    const zip = (files: Record<string, string>) => { const archive = new JSZip(); for (const [name, body] of Object.entries(files)) archive.file(name, body); return archive.generateAsync({ type: "uint8array" }) }
    await expect(unpackUleaf(await zip({ "readme.txt": "hi" }))).rejects.toThrow("not an Underleaf document")
    await expect(unpackUleaf(await zip({ "uleaf.json": JSON.stringify({ format: "uleaf", version: 9 }), "document.json": "{}" }))).rejects.toThrow("newer Underleaf")
    await expect(unpackUleaf(await zip({ "uleaf.json": JSON.stringify({ format: "uleaf", version: 1 }), "document.json": "{}" }))).rejects.toThrow("damaged")
    const sneaky = await zip({ "uleaf.json": JSON.stringify({ format: "uleaf", version: 1 }), "document.json": JSON.stringify(blank("x")), "assets/../../evil.sh": "rm", "assets/ok.png": "png" })
    const unpacked = await unpackUleaf(sneaky)
    expect([...unpacked.assets.keys()]).toEqual(["ok.png"])
    await mkdir(path.join(root, "nested"))
    await writeImportedDocument(path.join(root, "nested", "x.underleaf"), unpacked)
    await expect(readFile(path.join(root, "evil.sh"))).rejects.toThrow()
  })
})

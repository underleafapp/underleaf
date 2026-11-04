import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * The packaged CLI loads the keyring with plain Node ESM, which needs the file extension
 * for packages without an `exports` map. Vitest and Bun guess extensions, so check with Node.
 */
describe("system keyring import", () => {
  it.each(["credentials.ts", "runtime.ts"])("%s uses a specifier Node ESM can resolve", (file) => {
    const source = readFileSync(join(import.meta.dirname, file), "utf8")
    const specifier = /import\("(@napi-rs\/keyring[^"]*)"\)/.exec(source)?.[1]
    expect(specifier).toBeDefined()
    const exports = execFileSync(process.env.NODE_BINARY ?? "node", [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(specifier)}); console.log(["getPassword", "setPassword", "deletePassword"].every((name) => typeof m[name] === "function"))`,
    ], { cwd: join(import.meta.dirname, "../.."), encoding: "utf8" })
    expect(exports.trim()).toBe("true")
  })
})

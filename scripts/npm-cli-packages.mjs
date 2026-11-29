// Assemble the npm packages for a CLI release from per-platform executables:
//
//   node scripts/npm-cli-packages.mjs --version 1.2.3 --binaries <dir> [--out release-npm] [--allow-missing]
//
// <dir> holds one folder per platform package, as the release workflow
// downloads them: <dir>/underleaf-darwin-arm64/underleaf, …/underleaf-win32-x64/underleaf.exe.
// The macOS folders also hold Underleaf.app (scripts/build-mac-app.mjs), which
// ships in the package as app/Underleaf.app for the install script to copy
// into ~/Applications.
// The output has one folder per package; publish the platform packages first,
// then `underleaf`, whose launcher runs the executable npm installed for the machine.
import { chmod, cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const { values } = parseArgs({
  options: {
    version: { type: "string" },
    binaries: { type: "string" },
    out: { type: "string" },
    "allow-missing": { type: "boolean" },
  },
})
const version = values.version
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error("Pass --version as a semver version such as 1.2.3.")
if (!values.binaries) throw new Error("Pass --binaries with the downloaded platform executables.")
const binaries = path.resolve(values.binaries)
const out = path.resolve(values.out ?? path.join(root, "release-npm"))
const template = path.join(root, "npm/underleaf")
const { PLATFORMS } = JSON.parse(await readFile(path.join(template, "platforms.json"), "utf8"))
const repository = { type: "git", url: "git+https://github.com/underleafapp/underleaf.git" }
const common = { version, homepage: "https://underleaf.xyz", repository, license: "UNLICENSED" }

await rm(out, { recursive: true, force: true })
const included = []
for (const platform of PLATFORMS) {
  const executable = platform.os === "win32" ? "underleaf.exe" : "underleaf"
  const source = path.join(binaries, platform.package, executable)
  const present = await stat(source).then(info => info.isFile(), () => false)
  if (!present) {
    if (values["allow-missing"]) { process.stderr.write(`Skipping ${platform.package}: ${source} is missing.\n`); continue }
    throw new Error(`Missing ${source}. Every platform must be built for a release (or pass --allow-missing for a test).`)
  }
  const directory = path.join(out, platform.package)
  await mkdir(path.join(directory, "bin"), { recursive: true })
  await cp(source, path.join(directory, "bin", executable))
  await chmod(path.join(directory, "bin", executable), 0o755)
  const files = ["bin/"]
  if (platform.os === "darwin") {
    const app = path.join(binaries, platform.package, "Underleaf.app")
    if (await stat(path.join(app, "Contents", "MacOS", "Underleaf")).then(info => info.isFile(), () => false)) {
      await cp(app, path.join(directory, "app", "Underleaf.app"), { recursive: true })
      // Artifact downloads drop the executable bit; the signature does not cover it.
      await chmod(path.join(directory, "app", "Underleaf.app", "Contents", "MacOS", "Underleaf"), 0o755)
      files.push("app/")
    } else if (!values["allow-missing"]) {
      throw new Error(`Missing ${app}. The macOS packages ship the app (or pass --allow-missing for a test).`)
    }
  }
  await writeFile(path.join(directory, "package.json"), `${JSON.stringify({
    name: platform.package,
    ...common,
    description: `The Underleaf CLI executable for ${platform.os}-${platform.cpu}. Install 'underleaf' instead.`,
    os: [platform.os],
    cpu: [platform.cpu],
    ...(platform.libc ? { libc: [platform.libc] } : {}),
    files,
    preferUnplugged: true,
  }, null, 2)}\n`)
  await writeFile(path.join(directory, "README.md"), `# ${platform.package}\n\nThe self-contained Underleaf executable for ${platform.os}-${platform.cpu}. Install it through the \`underleaf\` package: \`npm install -g underleaf\`.\n`)
  included.push(platform.package)
}
if (included.length === 0) throw new Error("No platform executables were found.")

const main = path.join(out, "underleaf")
await mkdir(path.join(main, "bin"), { recursive: true })
await cp(path.join(template, "bin/underleaf.js"), path.join(main, "bin/underleaf.js"))
await chmod(path.join(main, "bin/underleaf.js"), 0o755)
await cp(path.join(template, "platforms.json"), path.join(main, "platforms.json"))
await cp(path.join(template, "README.md"), path.join(main, "README.md"))
await writeFile(path.join(main, "package.json"), `${JSON.stringify({
  name: "underleaf",
  ...common,
  description: "Write, edit and render Underleaf documents from a terminal or an AI agent (CLI and MCP server).",
  keywords: ["underleaf", "pdf", "mcp", "cli", "documents", "latex-alternative"],
  bin: { underleaf: "bin/underleaf.js" },
  files: ["bin/", "platforms.json"],
  engines: { node: ">=18" },
  optionalDependencies: Object.fromEntries(included.map(name => [name, version])),
}, null, 2)}\n`)
process.stdout.write(`${JSON.stringify({ version, out, packages: [...included, "underleaf"] })}\n`)

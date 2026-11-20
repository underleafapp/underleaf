import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import { CliInputError, COMMAND_PATHS, commandOptionGrammar, parseArguments, stripHelpOptions } from "./arguments"
import { COMMAND_DOCS, COMMAND_GROUPS } from "./help-commands"

/** Every option of every command has an entry here (help-commands.test.ts checks it). */
export const OPTION_DETAILS: Readonly<Record<string, string>> = {
  json: "Write structured output to stdout; progress stays on stderr.",
  root: "The project folder. Relative file targets and output paths resolve from here, and local listing and creation happen here (default: the current directory). For agents, the only folder they may touch.",
  target: "The document: file:<path> for a local file, cloud:<profile>/<id> for a cloud document.",
  profile: "A cloud account profile (default: default). For templates, 'local' means templates on this computer.",
  "target-kind": "Only report capabilities for local, cloud or live targets.",
  operations: "Path to a JSON file holding an array of native operations. 'underleaf capabilities --json' lists them.",
  bibtex: "Path to a UTF-8 .bib file.",
  "bibliography-id": "Merge into this bibliography block instead of the document's only one.",
  "on-conflict": "skip (default) keeps existing entries with the same key; replace overwrites them.",
  "file-digest": "For local writes: the fileDigest from your last read. Stops you overwriting changes made since. Do not pass revision/version flags.",
  "expect-revision": "For cloud writes: the revision from your last read.",
  "expect-version": "For cloud writes: the serverVersion from your last read; required with --expect-revision.",
  "operation-id": "A unique name for this write. Reuse it only to retry the same request; the retry then returns the first result instead of applying twice. Generated when left out.",
  format: "render/export: pdf, png, html, markdown, docx, latex (a .zip with main.tex, references.bib and figures/), web (responsive page), slides (deck) or email. document read: json (default) or compact (Underleaf Markdown with {#id} on every block).",
  markdown: "Path to a UTF-8 Underleaf Markdown file (GFM, $math$, {#id}, [@cite], @ref, ```bibtex, ```chart, ```mermaid, ```underleaf).",
  after: "Insert after this top-level block ID (default: end of the document).",
  before: "Insert before this top-level block ID.",
  replace: "Comma-separated, contiguous top-level block IDs to replace with the Markdown.",
  out: "Where to write the file. render, export and preview: the command waits for completion when this is given.",
  wait: "Wait for the job to finish; otherwise print its jobId straight away.",
  "timeout-ms": "Give up waiting after this many milliseconds (default 30 minutes).",
  overwrite: "Allow replacing an existing output file.",
  options: "Path to a JSON object of format-specific render options (see 'formats list').",
  pages: "Comma-separated, one-based page numbers for PNG output (default: every page).",
  ppi: "PNG resolution, 72 to 600 (default 144).",
  offset: "Skip this many top-level blocks or items (paging).",
  limit: "Return at most this many blocks or items.",
  "max-bytes": "Stop a read at about this many bytes (1024 to 2,000,000; default 250,000).",
  revision: "Fail unless the document is still at this revision.",
  query: "Only list entries whose title matches this text.",
  cursor: "Continue a listing from the nextCursor of the previous page.",
  "include-trashed": "Include documents in the trash.",
  from: "Create the document by importing this file (.md, .docx, .pdf, .html, an image or .underleaf).",
  title: "Document title.",
  starred: "true (default) to star, false to unstar.",
  force: "Required for permanent deletion.",
  steps: "How many writes to undo, 1 to 50 (default 1).",
  "from-snapshot": "The earlier version: v<number> from 'history list', or a snapshot ID.",
  "to-snapshot": "The later version (default: the current document).",
  "snapshot-id": "A version (v<number>) or named checkpoint ID from 'history list'.",
  version: "A version number from 'history list' (the same as --snapshot-id v<number>).",
  reason: "A short label for the checkpoint, shown in history lists.",
  publishing: "Path to a JSON file with the full publishing settings object.",
  variables: "Path to a JSON file holding an array of {\"key\", \"value\"} pairs.",
  preset: "A preset ID from 'presets list': compact, normal, wide, article, conference or thesis.",
  "node-type": "A block type, e.g. p, heading, table, image, barchart, linechart, piechart, drawing, mermaid, equation.",
  "asset-id": "An asset ID from 'assets list'.",
  source: "Path to the input file.",
  "node-id": "The image block the asset belongs to.",
  "mime-type": "The file's media type (default: guessed from the extension).",
  "file-name": "The name to store the asset under (default: the source's name).",
  definition: "Path to a template JSON file: {\"title\", \"description\"?, \"state\"}.",
  "template-id": "A template ID from 'templates list'.",
  "expect-template-revision": "The template's revision from 'templates get', so you do not overwrite someone else's change.",
  "template-profile": "Where the template lives: local (default for local documents) or a cloud profile.",
  "review-id": "The import review ID from 'import preview' (or from the finished 'import start' job).",
  "source-digest": "The sourceDigest printed with the import review.",
  "selected-items": "Comma-separated import item IDs to keep (default: all).",
  "create-path": "Import into a new local file at this path.",
  "create-profile": "Import into a new cloud document in this profile.",
  "job-id": "A job ID printed by render, export, preview or import start.",
  "artifact-id": "An artifact ID from 'jobs status'.",
  "local-target": "The local file to copy, as file:<path>.",
  "cloud-target": "The cloud document to copy, as cloud:<profile>/<id>.",
  "login-id": "The login ID printed by 'auth login --no-wait'.",
  "api-url": "The Underleaf server to sign in to (default https://underleaf.xyz).",
  scopes: "Comma-separated permissions to request (default: all agent permissions).",
  "client-name": "The name shown for this connection in Settings → Agent connections.",
  "no-wait": "Print the login handle and return instead of waiting for approval.",
  watch: "render: keep re-rendering the PDF (default <name>.pdf beside the file) every time the file changes. preview: serve a live preview on localhost that updates every time the file changes.",
  port: "Port for 'preview --watch' (default 4729, or a free port if that one is taken). An explicit port must be free.",
  "no-launch": "Print the URL without opening a browser.",
  "no-editor": "Don't host the local editor or return editor links (for agents started from an editor that is already open).",
  against: "check: a format spec to check the document against: a built-in id (generic-article, generic-conference-two-column, generic-thesis) or the path to a spec JSON file. Prints every rule the document breaks and exits non-zero while any is an error.",
  "no-render": "check --against: do not render; rules that need a rendered page (page count, layout overflow) are reported as skipped.",
  remove: "Remove the Underleaf registration (and the skill).",
  check: "connect: only report whether Underleaf is registered. update: only report whether a newer version exists.",
  "skills-only": "Only refresh Underleaf skills that are already installed (used by 'underleaf update').",
  "no-skill": "Register the MCP server without installing the Underleaf skill.",
  tools: "all (default) or core. core registers only the document, apply, read, render and history tools, about half the tool list the agent reads every turn. Import, templates, assets, cloud copies and sign-in stay available through the CLI.",
  topic: "Guide topic to print, e.g. quickstart, install, agents, editing, markdown, render, mcp, environment, or all. Also accepted as 'underleaf guide <topic>'.",
  "state-directory": "Where the MCP server keeps jobs and receipts (default: the Underleaf cache directory).",
}

/** Per-command wording where an option means something narrower than its general entry. */
const OPTION_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  format: Object.fromEntries([
    ...["render", "export", "preview"].map((command) => [command, "pdf, png, html, markdown, docx, latex, web, slides or email (default: pdf; png for preview)."]),
    ...["document read", "documents get"].map((command) => [command, "json (default) or compact: Underleaf Markdown with {#id} after every block, easiest to read and edit."]),
  ]),
  watch: {
    render: "Keep re-rendering the PDF (default <name>.pdf beside the file, or --out) every time the file changes, until Ctrl+C.",
    preview: "Serve a live preview on 127.0.0.1 that refreshes every time the file changes, until Ctrl+C. Also keeps <name>.pdf up to date.",
  },
  check: {
    "connect claude": "Only report whether Underleaf is registered, and at which scope.",
    "connect codex": "Only report whether Underleaf is registered.",
    update: "Only report whether a newer version exists.",
  },
  out: {
    "documents create": "With --from: the new local file to import into.",
    pull: "The new local file to write.",
    "assets read": "The file to save the asset to.",
  },
  root: {
    setup: "The folder agents may use (default: your home folder).",
    "connect claude": "The folder the agent may use (default: the current directory).",
    "connect codex": "The folder the agent may use (default: the current directory).",
    "mcp serve": "The only folder whose files the agent may read or write (default: the current directory).",
  },
  profile: {
    "documents list": "List this cloud account's documents instead of a local folder.",
    "documents create": "Create the document in this cloud account instead of a local folder.",
    push: "The cloud account to copy into.",
  },
}

function optionDescription(command: string, name: string): string {
  return OPTION_OVERRIDES[name]?.[command] ?? OPTION_DETAILS[name] ?? `${name.replaceAll("-", " ")} option.`
}

const MUTATING_FLAGS = ["file-digest", "expect-revision"]

/** Resolve complete commands and command groups without constructing a runtime. */
export function cliHelp(argv: readonly string[]) {
  const paths = [...COMMAND_PATHS, ...COMMAND_PATHS.filter((parts) => parts.length > 1).map((parts) => parts.slice(0, -1)), []]
  const parsed = parseArguments(stripHelpOptions(argv), paths)
  if (parsed.positional.length > 0) {
    throw new CliInputError(`Unknown command '${[...parsed.command, ...parsed.positional].join(" ")}'.`)
  }
  const command = parsed.command.join(" ")
  const options = commandOptionGrammar(command).map((option) => ({ ...option, description: optionDescription(command, option.name) }))
  const allowed = new Set(options.map((option) => option.name))
  for (const name of parsed.flags.keys()) if (!allowed.has(name)) throw new CliInputError(`Option '--${name}' is not supported by '${command || "help"}'.`)
  const children = COMMAND_PATHS.filter((parts) => parts.length > parsed.command.length && parsed.command.every((part, index) => parts[index] === part)).map((parts) => parts.join(" "))
  const doc = COMMAND_DOCS[command]
  const writes = options.some((option) => MUTATING_FLAGS.includes(option.name))
  return {
    apiVersion: AGENT_API_VERSION,
    command: command || "underleaf",
    usage: `underleaf${command ? ` ${command}` : ""}${!doc && children.length ? " <command>" : ""}${command === "guide" ? " [topic]" : ""} [options]`,
    ...(doc ? { summary: doc.summary } : {}),
    ...(doc?.description ? { description: doc.description } : {}),
    options,
    commands: children,
    commandSummaries: Object.fromEntries(children.map((child) => [child, COMMAND_DOCS[child]?.summary ?? ""])),
    notes: !doc ? [`Run 'underleaf ${command ? `${command} ` : ""}<command> --help' for a command's options and examples.`, "Use <command> --help --json for machine-readable command help."] : [
      ...(command === "documents create" ? ["Blank creation returns a unique native file inside --root. Use --out only with --from for a local import."] : []),
      "Targets are explicit: file:<path> for a local file, cloud:<profile>/<id> for a cloud document.",
      ...(writes || !command ? ["Local mutations use --file-digest. Cloud mutations use --expect-revision and --expect-version. Read the document first to get them."] : []),
      "Use capabilities for native operation schemas and schemas get --node-type <type> for native node properties.",
      "Use <command> --help --json for machine-readable command help.",
    ],
    examples: doc?.examples ?? [],
    ...(doc?.guide ? { guide: `underleaf guide ${doc.guide}` } : {}),
  }
}

type CliHelp = ReturnType<typeof cliHelp>

function wrap(text: string, indent: string, width = 92): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      lines.push(indent + line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(indent + line)
  return lines
}

function commandList(commands: readonly string[], summaries: Readonly<Record<string, string>>): string[] {
  const width = Math.min(24, Math.max(...commands.map((command) => command.length)) + 2)
  return commands.flatMap((command) => {
    const summary = summaries[command] ?? COMMAND_DOCS[command]?.summary ?? ""
    const head = `  ${command.padEnd(width)}`
    const [first = "", ...rest] = wrap(summary, " ".repeat(head.length))
    return command.length + 2 > width
      ? [`  ${command}`, ...wrap(summary, " ".repeat(width + 2))]
      : [head + first.trimStart(), ...rest]
  })
}

function formatRootHelp(help: CliHelp): string {
  return [
    "Underleaf writes and typesets documents from the terminal, for you and for coding agents.",
    "",
    "Usage: underleaf <command> [options]",
    "",
    "New here? Run 'underleaf guide quickstart'. 'underleaf guide' lists every topic.",
    ...COMMAND_GROUPS.flatMap((group) => ["", `${group.title}:`, ...commandList(group.commands, help.commandSummaries)]),
    "",
    "Global options:",
    "  --root <folder>  Project folder (default: the current directory).",
    "  --json           Structured output on stdout.",
    "  --help           Help for any command or group, e.g. 'underleaf render --help'.",
    "  --version        Print the version.",
    "",
    "Targets: file:<path> for a local file, cloud:<profile>/<id> for a cloud document.",
    ...wrap("Exit codes: 0 ok, 2 invalid input, 3 sign-in or permission, 4 conflict or not found, 5 storage or unknown outcome, 6 render failed or quota, 7 timeout, 8 cancelled.", ""),
  ].join("\n")
}

export function formatCliHelp(help: CliHelp): string {
  if (help.command === "underleaf") return formatRootHelp(help)
  const optionWidth = Math.min(28, Math.max(...help.options.map((option) => option.name.length + (option.type === "value" ? 10 : 2))) + 2)
  return [
    `Usage: ${help.usage}`,
    ...(help.summary ? ["", help.summary] : []),
    ...(help.description ? ["", ...wrap(help.description, "")] : []),
    ...(help.commands.length ? ["", "Commands:", ...commandList(help.commands, help.commandSummaries)] : []),
    "", "Options:",
    ...help.options.flatMap((option) => {
      const name = `--${option.name}${option.type === "value" ? " <value>" : ""}`
      const description = wrap(option.description, " ".repeat(optionWidth + 2))
      return name.length + 2 > optionWidth
        ? [`  ${name}`, ...description]
        : [`  ${name.padEnd(optionWidth)}${(description[0] ?? "").trimStart()}`, ...description.slice(1)]
    }),
    `  ${"--help".padEnd(optionWidth)}Show this help.`,
    ...(help.examples.length ? ["", "Examples:", ...help.examples.map((example) => `  ${example}`)] : []),
    "", "Notes:", ...help.notes.flatMap((note) => wrap(note, "  ")),
    ...(help.guide ? ["", `More: ${help.guide}`] : []),
  ].join("\n")
}

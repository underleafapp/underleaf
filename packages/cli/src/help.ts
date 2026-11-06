import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import { CliInputError, COMMAND_PATHS, commandOptionGrammar, parseArguments, stripHelpOptions } from "./arguments"

const OPTION_DETAILS: Readonly<Record<string, string>> = {
  target: "Explicit file:<path> or cloud:<profile>/<id> target.",
  root: "Allowed local project directory; relative file targets and output paths resolve from here. Also selects local creation/list scope.",
  profile: "Named cloud account profile; selects the cloud creation/list scope.",
  json: "Write structured output to stdout; progress stays on stderr.",
  operations: "Path to a JSON file containing a native operation array. Inspect capabilities for operation schemas.",
  bibtex: "Path to a UTF-8 .bib file to import into the document's bibliography.",
  "bibliography-id": "Merge into this bibliography block instead of the document's only one.",
  "on-conflict": "skip (default) keeps existing entries with the same key; replace overwrites them.",
  "file-digest": "For local mutations: the fileDigest returned by document read. Do not pass revision/version flags.",
  "expect-revision": "For cloud mutations: the revision returned by document read.",
  "expect-version": "For cloud mutations: the serverVersion returned by document read; required with --expect-revision.",
  "operation-id": "Unique retry identity. Reuse it only when retrying the same request.",
  format: "render/export: pdf, png, typst, html, markdown, or docx (local files export offline; cloud documents use the account's weekly DOCX quota). document read: json (default) or compact (Underleaf Markdown with {#id} on every block).",
  markdown: "Path to a UTF-8 Underleaf Markdown file (GFM, $math$, {#id}, [@cite], @ref, ```bibtex, ```underleaf).",
  after: "Insert after this top-level node ID (default: end of document).",
  before: "Insert before this top-level node ID.",
  replace: "Comma-separated contiguous top-level node IDs to replace with the Markdown.",
  out: "Destination path. Render waits for completion when this option is supplied.",
  wait: "Wait for the durable job to finish; otherwise return its jobId immediately.",
  overwrite: "Explicitly allow replacement of an existing output file.",
  pages: "Comma-separated, unique, one-based page numbers for PNG previews.",
  ppi: "PNG resolution, an integer from 72 through 600.",
  "source-digest": "Original sourceDigest from the persistent import review.",
  "selected-items": "Comma-separated import item IDs; omitted means all reviewed items.",
  remove: "Remove the Underleaf registration (and, for Claude Code, the installed skill).",
  check: "connect: report whether Underleaf is registered without changing anything. update: only report whether a newer version exists.",
  "skills-only": "Only rewrite Underleaf skills that are already installed (used by 'underleaf update').",
  "no-skill": "Register the MCP server without installing the Underleaf skill.",
  force: "Explicit acknowledgement for permanent document deletion.",
  watch: "render: keep running and re-render the local PDF every time the file changes (default output: <name>.pdf beside it). preview: serve a live preview on localhost that updates every time the file changes.",
  tools: "mcp serve, connect and setup: all (default) or core, which offers only the document, apply, read, render and history tools for a smaller tool list on every agent turn. Core leaves out import, templates, cloud push/pull, assets and render jobs over MCP; the CLI still has them.",
  port: "Port for 'preview --watch' (default 4729, or a free port if it is taken).",
  "no-launch": "Print the URL without opening a browser.",
  "local-target": "The local file to copy, as file:<path>.",
  "cloud-target": "The cloud document to copy, as cloud:<profile>/<id>.",
  topic: "Guide topic to print, e.g. install, agents, editing, markdown, render, cloud. Also accepted as 'underleaf guide <topic>'.",
}

/** One line per command for 'underleaf --help' and group help. */
const COMMAND_SUMMARIES: Readonly<Record<string, string>> = {
  guide: "Read the manual: install, agents, editing, rendering, cloud",
  capabilities: "List native operations and their schemas",
  doctor: "Report what this installation can do and signed-in accounts",
  setup: "Connect every agent found on PATH (MCP server and skill)",
  update: "Install the latest version",
  version: "Show version, install method and platform",
  "connect codex": "Register Underleaf with Codex",
  "connect claude": "Register Underleaf with Claude Code and install the skill",
  open: "Edit a local file in the local editor, or print a cloud document's link",
  "operation receipt": "Look up the outcome of a write by its operation ID",
  "auth login": "Sign in to underleaf.xyz",
  "auth status": "Show the signed-in account",
  "auth logout": "Sign out and remove the stored credential",
  "auth complete": "Finish a sign-in started without a browser",
  "auth cancel": "Cancel a pending sign-in",
  "profiles list": "List signed-in account profiles",
  "profiles use": "Choose the default profile",
  "account overview": "Show plan, usage and settings links",
  "fonts list": "List bundled fonts",
  "presets list": "List page setup presets",
  "presets apply": "Apply a page setup preset",
  "formats list": "List render and export formats",
  "schemas get": "Show the properties of one block type",
  "documents list": "List local or cloud documents",
  "documents get": "Read a document with metadata",
  "documents create": "Create a blank document, or import one with --from",
  "documents rename": "Rename a document",
  "documents duplicate": "Duplicate a document",
  "documents star": "Star or unstar a document",
  "documents trash": "Move a document to the trash",
  "documents restore": "Restore a document from the trash",
  "documents delete": "Delete a document permanently (needs --force)",
  "document read": "Read content as JSON or compact Underleaf Markdown",
  "document write": "Insert or replace blocks with Underleaf Markdown",
  "document apply": "Apply a JSON file of native operations",
  "document diff": "Compare the document with a saved version",
  "document undo": "Undo the latest writes",
  check: "Report problems without writing or rendering",
  "publishing get": "Show page and publishing settings",
  "publishing set": "Replace page and publishing settings",
  "variables get": "Show document variables",
  "variables set": "Replace document variables",
  "bibliography import": "Import BibTeX into the bibliography",
  "assets list": "List images and files",
  "assets read": "Save an asset to a file",
  "assets add": "Add an image to an image block",
  "assets replace": "Replace an asset's file",
  "assets remove": "Remove an asset",
  "templates list": "List templates",
  "templates get": "Show one template",
  "templates save": "Save a template",
  "templates apply": "Apply a template to a document",
  "templates delete": "Delete a template",
  "templates publish": "Publish a template to the marketplace",
  "templates upvote": "Upvote a marketplace template",
  "import start": "Start importing a PDF, Word, Markdown or HTML file",
  "import preview": "Review an import without starting a job",
  "import read": "Read an import review",
  "import commit": "Create or update a document from an import review",
  export: "Export to a file (pdf, png, typst, html, markdown, docx)",
  render: "Render a PDF or other format; --watch keeps it up to date",
  preview: "Render page PNGs; --watch serves a live preview",
  "jobs status": "Check a render or import job",
  "jobs cancel": "Cancel a job",
  "jobs artifact": "Save a job's output to a file",
  "history list": "List saved versions",
  "history get": "Read one saved version",
  "history snapshot": "Save a named checkpoint",
  "history diff": "Compare two versions",
  "history restore": "Restore a saved version",
  pull: "Copy a cloud document to a new local file",
  push: "Copy a local file to a new cloud document",
  "mcp serve": "Run the MCP server over stdio for an agent",
}

const EXAMPLES: Readonly<Record<string, readonly string[]>> = {
  guide: ["underleaf guide", "underleaf guide editing", "underleaf guide markdown --json"],
  "documents create": ['underleaf documents create --root ./project --title "Report" --json'],
  "document read": ['underleaf document read --root ./project --target "file:report.underleaf" --json', 'underleaf document read --root ./project --target "file:report.underleaf" --format compact'],
  "document write": ['underleaf document write --root ./project --target "file:report.underleaf" --markdown section.md --after <node-id> --file-digest <observed-fileDigest> --operation-id <unique-id> --json'],
  "document apply": ['underleaf document apply --root ./project --target "file:report.underleaf" --operations ./operations.json --file-digest <observed-fileDigest> --operation-id <unique-id> --json'],
  "bibliography import": ['underleaf bibliography import --root ./project --target "file:report.underleaf" --bibtex refs.bib --file-digest <observed-fileDigest> --operation-id <unique-id> --json'],
  check: ['underleaf check --root ./project --target "file:report.underleaf" --json'],
  render: ['underleaf render --root ./project --target "file:report.underleaf" --format pdf --out report.pdf --json', 'underleaf render --root ./project --target "file:report.underleaf" --watch'],
  preview: ['underleaf preview --root ./project --target "file:report.underleaf" --pages 1 --out page-1.png', 'underleaf preview --root ./project --target "file:report.underleaf" --watch'],
  open: ['underleaf open --root ./project --target "file:report.underleaf"', 'underleaf open --target cloud:default/<document-id>'],
  push: ['underleaf push --root ./project --local-target "file:report.underleaf" --profile default --json'],
  pull: ['underleaf pull --root ./project --cloud-target cloud:default/<document-id> --out report.underleaf --json'],
  "mcp serve": ['underleaf mcp serve --root ./project', 'underleaf mcp serve --root ./project --tools core'],
  setup: ['underleaf setup', 'underleaf setup --root ~/Documents --json', 'underleaf setup --tools core'],
  update: ['underleaf update', 'underleaf update --check --json'],
  version: ['underleaf version --json', 'underleaf --version'],
  "connect claude": ['underleaf connect claude --root ~/Documents', 'underleaf connect claude --check --json'],
  "connect codex": ['underleaf connect codex --root ~/Documents', 'underleaf connect codex --check --json'],
}

/** Resolve complete commands and command groups without constructing a runtime. */
export function cliHelp(argv: readonly string[]) {
  const paths = [...COMMAND_PATHS, ...COMMAND_PATHS.filter((parts) => parts.length > 1).map((parts) => parts.slice(0, -1)), []]
  const parsed = parseArguments(stripHelpOptions(argv), paths)
  if (parsed.positional.length > 0) throw new CliInputError(`Unknown command '${[...parsed.command, ...parsed.positional].join(" ")}'.`)
  const command = parsed.command.join(" ")
  const options = commandOptionGrammar(command).map((option) => ({ ...option, description: OPTION_DETAILS[option.name] ?? `${option.name.replaceAll("-", " ")} option.` }))
  const allowed = new Set(options.map((option) => option.name))
  for (const name of parsed.flags.keys()) if (!allowed.has(name)) throw new CliInputError(`Option '--${name}' is not supported by '${command || "help"}'.`)
  const children = COMMAND_PATHS.filter((parts) => parts.length > parsed.command.length && parsed.command.every((part, index) => parts[index] === part)).map((parts) => parts.join(" "))
  return {
    apiVersion: AGENT_API_VERSION,
    command: command || "underleaf",
    usage: `underleaf${command ? ` ${command}` : " <command>"} [options]`,
    options,
    commands: children,
    commandSummaries: Object.fromEntries(children.map((child) => [child, COMMAND_SUMMARIES[child] ?? ""])),
    notes: [
      ...(command === "" ? ["New here? Run 'underleaf guide' for the manual, or 'underleaf guide install' to get set up."] : []),
      ...(command === "documents create" ? ["Blank creation returns a unique native file inside --root. Use --out only with --from for a local import."] : []),
      "Targets are explicit; no operation selects an open browser document implicitly.",
      "Local mutations use --file-digest. Cloud mutations use --expect-revision and --expect-version.",
      "Use capabilities for native operation schemas and schemas get --node-type <type> for native node properties.",
      "Use <command> --help --json for machine-readable command help.",
    ],
    examples: EXAMPLES[command] ?? [],
  }
}

export function formatCliHelp(help: ReturnType<typeof cliHelp>): string {
  return [
    help.usage,
    ...(help.commands.length ? ["", "Commands:", ...formatCommands(help)] : []),
    "", "Options:", ...help.options.map((option) => `  --${option.name}${option.type === "value" ? " <value>" : ""}  ${option.description}`),
    "  --help  Show this help.",
    "", ...help.notes,
    ...(help.examples.length ? ["", "Examples:", ...help.examples] : []),
  ].join("\n")
}

function formatCommands(help: ReturnType<typeof cliHelp>): string[] {
  const width = Math.max(...help.commands.map((command) => command.length))
  return help.commands.map((command) => {
    const summary = help.commandSummaries[command]
    return summary ? `  ${command.padEnd(width)}  ${summary}` : `  ${command}`
  })
}

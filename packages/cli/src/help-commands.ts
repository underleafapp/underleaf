/**
 * What each command does, for people running the CLI by hand. `cliHelp` joins
 * this with the argument grammar, so every command path must have an entry
 * (help-commands.test.ts checks it).
 */
export interface CommandDoc {
  /** One line, shown in command lists. */
  summary: string
  /** A few sentences shown under the usage line of the command's own help. */
  description?: string
  examples: readonly string[]
  /** The `underleaf guide <topic>` that covers this command in depth. */
  guide?: string
}

const T = '--root ./project --target "file:report.underleaf"'

export const COMMAND_DOCS: Readonly<Record<string, CommandDoc>> = {
  guide: {
    summary: "Read the manual: install, editing, rendering, history, agents.",
    description: "With no topic, prints the overview and the list of topics. 'underleaf guide all' prints every topic in order.",
    examples: ["underleaf guide", "underleaf guide quickstart", "underleaf guide markdown", "underleaf guide --topic render --json", "underleaf guide all | less"],
  },
  setup: {
    summary: "Connect every agent found on PATH (Claude Code, Codex) and install the Underleaf skill.",
    description: "Registers 'underleaf mcp serve' at user scope with your home directory as its root, so the tools load in every folder. Run it again after installing a new agent. One agent failing does not stop the others.",
    examples: ["underleaf setup", "underleaf setup --root ~/Documents", "underleaf setup --tools core", "underleaf setup --no-skill --json"],
    guide: "agents",
  },
  update: {
    summary: "Update the CLI to the latest release and refresh installed skills.",
    description: "Updates the way this copy was installed: npm installs run 'npm install -g underleaf@<version>', install-script copies download and verify the new executable. --check only reports.",
    examples: ["underleaf update", "underleaf update --check", "underleaf update --check --json"],
    guide: "install",
  },
  version: {
    summary: "Print the version, install method and platform package.",
    examples: ["underleaf version", "underleaf --version", "underleaf version --json"],
  },
  doctor: {
    summary: "Check the installation: renderer, import and format capabilities.",
    examples: ["underleaf doctor --json"],
    guide: "errors",
  },
  "connect claude": {
    summary: "Register the MCP server with Claude Code at user scope and install the skill.",
    description: "Replaces any earlier user-scope entry. --check reports whether it is registered (and warns when a project-only entry would shadow it); --remove removes the entry and the skill.",
    examples: ["underleaf connect claude --root ~/Documents", "underleaf connect claude --root ~/Documents --tools core", "underleaf connect claude --check --json", "underleaf connect claude --remove"],
    guide: "agents",
  },
  "connect codex": {
    summary: "Register the MCP server with Codex.",
    description: "--check reports whether it is registered; --remove removes it. 'underleaf setup' also installs the skill into $CODEX_HOME/skills.",
    examples: ["underleaf connect codex --root ~/Documents", "underleaf connect codex --check --json", "underleaf connect codex --remove"],
    guide: "agents",
  },
  "mcp serve": {
    summary: "Run the MCP server over stdio (agents start this; you rarely run it yourself).",
    description: "stdout carries protocol messages only. --root limits which local files the agent may touch. --tools core offers only the document, apply, read, render and history tools, roughly halving the tool list the agent reads every turn. --no-editor leaves out the localhost editor and its links; the editor's own agent panel starts the server this way.",
    examples: ["underleaf mcp serve --root ./project", "underleaf mcp serve --root ./project --tools core"],
    guide: "mcp",
  },
  capabilities: {
    summary: "List what this runtime supports: operations, formats, import types, limits.",
    examples: ["underleaf capabilities --json", "underleaf capabilities --target-kind local --json"],
    guide: "reference",
  },
  "operation receipt": {
    summary: "Look up what happened to a write by its operation ID (after a timeout or crash).",
    examples: [`underleaf operation receipt ${T} --operation-id fix-typo-1 --json`],
    guide: "targets",
  },








  "fonts list": {
    summary: "List the bundled fonts you can use in publishing settings and on blocks.",
    examples: ["underleaf fonts list --json"],
    guide: "reference",
  },
  "presets list": {
    summary: "List publishing presets: margin sizes and the built-in styles.",
    examples: ["underleaf presets list --json"],
    guide: "layout",
  },
  "presets apply": {
    summary: "Apply a margin preset, or a style (look and layout together).",
    examples: [`underleaf presets apply ${T} --preset conference --file-digest <fileDigest>`],
    guide: "layout",
  },
  "styles list": {
    summary: "List the styles you can apply: built-in ones and those you saved in the editor.",
    examples: ["underleaf styles list --json"],
    guide: "layout",
  },
  "styles apply": {
    summary: "Apply a style: fonts, colors, size, spacing, columns and numbering together.",
    examples: [`underleaf styles apply ${T} --style humanities --file-digest <fileDigest>`],
    guide: "layout",
  },
  "formats list": {
    summary: "List render and export formats and what each supports.",
    examples: ["underleaf formats list --json"],
    guide: "render",
  },
  "schemas get": {
    summary: "Print the properties of one block type (chart, drawing, table, ...).",
    examples: ["underleaf schemas get --node-type barchart --json", "underleaf schemas get --node-type table --json"],
    guide: "reference",
  },
  "documents list": {
    summary: "List the documents in a local folder (--root).",
    examples: ["underleaf documents list --root ./project", "underleaf documents list --root ./project --query thesis --json"],
    guide: "editing",
  },
  "documents get": {
    summary: "Read a document's metadata and content (same as 'document read', with --revision).",
    examples: [`underleaf documents get ${T} --json`],
    guide: "editing",
  },
  "documents create": {
    summary: "Create a blank document, or a new one from a Markdown, DOCX, PDF, HTML or image file.",
    description: "Blank creation picks a unique file name inside --root and prints its target. With --from, the file is imported in one step into the --out file.",
    examples: [
      'underleaf documents create --root ./project --title "Report"',
      "underleaf documents create --root ./project --from draft.md --out report.underleaf",
    ],
    guide: "editing",
  },
  "documents rename": {
    summary: "Change a document's title.",
    examples: [`underleaf documents rename ${T} --title "Final report" --file-digest <fileDigest>`],
    guide: "editing",
  },
  "documents duplicate": {
    summary: "Make a copy of a document next to it.",
    examples: [`underleaf documents duplicate ${T} --file-digest <fileDigest> --json`],
    guide: "editing",
  },
  "documents star": {
    summary: "Star (or with --starred false, unstar) a document.",
    examples: [`underleaf documents star ${T} --file-digest <fileDigest>`, `underleaf documents star ${T} --starred false --file-digest <fileDigest>`],
    guide: "editing",
  },
  "documents trash": {
    summary: "Move a document to the trash (restorable).",
    examples: [`underleaf documents trash ${T} --file-digest <fileDigest>`],
    guide: "editing",
  },
  "documents restore": {
    summary: "Bring a document back from the trash.",
    examples: [`underleaf documents restore ${T} --file-digest <fileDigest>`],
    guide: "editing",
  },
  "documents delete": {
    summary: "Delete a document permanently (needs --force).",
    examples: [`underleaf documents delete ${T} --force --file-digest <fileDigest>`],
    guide: "editing",
  },
  "document read": {
    summary: "Print a document, as JSON or as Underleaf Markdown (--format compact).",
    description: "Reads are paged by top-level blocks (--offset, --limit). The result carries the fileDigest that your next write must quote.",
    examples: [`underleaf document read ${T} --format compact`, `underleaf document read ${T} --json`, `underleaf document read ${T} --offset 20 --limit 20 --format compact`],
    guide: "editing",
  },
  "document write": {
    summary: "Insert or replace blocks with a Markdown file.",
    description: "By default the blocks go at the end. --after or --before anchors them to a block ID; --replace swaps a run of top-level blocks. IDs come from 'document read --format compact', where every block ends with {#id}.",
    examples: [
      `underleaf document write ${T} --markdown intro.md --file-digest <fileDigest>`,
      `underleaf document write ${T} --markdown results.md --after sec-method --file-digest <fileDigest>`,
      `underleaf document write ${T} --markdown fixed.md --replace p-12,p-13 --file-digest <fileDigest>`,
    ],
    guide: "editing",
  },
  "document apply": {
    summary: "Apply a JSON array of native operations in one all-or-nothing batch.",
    description: "The most precise way to edit: replaceText, insertMarkdown, replaceWithMarkdown, setElementProperties, updatePublishing and the rest. 'underleaf capabilities --json' lists every operation and its arguments.",
    examples: [
      `underleaf document apply ${T} --operations ops.json --file-digest <fileDigest> --operation-id edit-1`,
      `echo '[{"name":"replaceText","args":{"find":"teh","replace":"the","all":true}}]' > ops.json`,
    ],
    guide: "editing",
  },
  "document diff": {
    summary: "Show what changed between two history versions (or a version and now).",
    examples: [`underleaf document diff ${T} --from-snapshot v3`, `underleaf document diff ${T} --from-snapshot v3 --to-snapshot v5 --json`],
    guide: "history",
  },
  "document undo": {
    summary: "Undo the last write (or the last --steps writes). The undo is itself a new version.",
    examples: [`underleaf document undo ${T} --file-digest <fileDigest>`, `underleaf document undo ${T} --steps 3 --file-digest <fileDigest>`],
    guide: "history",
  },
  check: {
    summary: "Check a document without rendering: broken references, bad math, schema problems. With --against, check it against a format spec.",
    description: "--against <spec> checks the document against a format spec (page, type, length, structure, integrity rules) and reports every rule it breaks as a format-* diagnostic; fix them and run it again until it exits 0. It renders once to measure page count and layout overflow; --no-render skips that and reports those rules as skipped (never as passing). Built-in specs are generic: generic-article, generic-conference-two-column, generic-thesis. A spec file is JSON; see 'underleaf guide editing'.",
    examples: [`underleaf check ${T}`, `underleaf check ${T} --json`, `underleaf check ${T} --against generic-conference-two-column`, `underleaf check ${T} --against my-spec.json --no-render --json`],
    guide: "editing",
  },
  "publishing get": {
    summary: "Print the publishing settings: page size, margins, fonts, numbering, columns.",
    examples: [`underleaf publishing get ${T} --json`],
    guide: "layout",
  },
  "publishing set": {
    summary: "Replace the publishing settings with a JSON file.",
    description: "To change one setting and keep the rest, use an updatePublishing operation with 'document apply' instead.",
    examples: [`underleaf publishing set ${T} --publishing publishing.json --file-digest <fileDigest>`],
    guide: "layout",
  },
  "variables get": {
    summary: "Print the document variables ({{key}} placeholders).",
    examples: [`underleaf variables get ${T} --json`],
    guide: "layout",
  },
  "variables set": {
    summary: "Replace the document variables with a JSON array of {key, value}.",
    examples: [`underleaf variables set ${T} --variables vars.json --file-digest <fileDigest>`],
    guide: "layout",
  },
  "bibliography import": {
    summary: "Merge a .bib file into the document's bibliography.",
    examples: [`underleaf bibliography import ${T} --bibtex refs.bib --file-digest <fileDigest>`, `underleaf bibliography import ${T} --bibtex refs.bib --on-conflict replace --file-digest <fileDigest>`],
    guide: "assets",
  },
  "assets list": {
    summary: "List the images and files a document uses.",
    examples: [`underleaf assets list ${T} --json`],
    guide: "assets",
  },
  "assets read": {
    summary: "Save one asset's bytes to a file.",
    examples: [`underleaf assets read ${T} --asset-id <asset-id> --out figure.png`],
    guide: "assets",
  },
  "assets add": {
    summary: "Attach an image file to an image block.",
    examples: [`underleaf assets add ${T} --source chart.png --node-id fig-results --file-digest <fileDigest>`],
    guide: "assets",
  },
  "assets replace": {
    summary: "Swap an asset's file, keeping every block that uses it.",
    examples: [`underleaf assets replace ${T} --asset-id <asset-id> --source chart-v2.png --file-digest <fileDigest>`],
    guide: "assets",
  },
  "assets remove": {
    summary: "Remove an asset from a document.",
    examples: [`underleaf assets remove ${T} --asset-id <asset-id> --file-digest <fileDigest>`],
    guide: "assets",
  },
  "templates list": {
    summary: "List your templates, kept on this computer.",
    examples: ["underleaf templates list", "underleaf templates list --query resume --json"],
    guide: "layout",
  },
  "templates get": {
    summary: "Print one template's definition.",
    examples: ["underleaf templates get --template-id <template-id> --json"],
    guide: "layout",
  },
  "templates save": {
    summary: "Save a template from a JSON definition (title, description, state).",
    examples: ["underleaf templates save --definition template.json", "underleaf templates save --definition template.json --template-id <id> --expect-template-revision <revision>"],
    guide: "layout",
  },
  "templates apply": {
    summary: "Apply a template's look and starting content to a document.",
    examples: [`underleaf templates apply ${T} --template-id <template-id> --file-digest <fileDigest>`],
    guide: "layout",
  },
  "templates delete": {
    summary: "Delete one of your templates.",
    examples: ["underleaf templates delete --template-id <id> --expect-template-revision <revision>"],
    guide: "layout",
  },


  "import start": {
    summary: "Import a PDF, DOCX, HTML, Markdown or image file in the background.",
    description: "Returns a job ID straight away; 'jobs status' shows the review ID once the conversion finishes. Use 'import preview' to wait for the review instead. Large scanned PDFs (OCR) are the main reason to use this.",
    examples: ["underleaf import start --root ./project --source paper.pdf --create-path ./project/paper.underleaf --json"],
    guide: "import",
  },
  "import preview": {
    summary: "Convert a file into an import review and print it (the usual way to import).",
    description: "The review lists the converted blocks, images and diagnostics and is kept for later commands. Check it with 'import read', then write it with 'import commit' into a new document (--create-path) or an existing one (--target).",
    examples: ["underleaf import preview --root ./project --source notes.docx --create-path ./project/notes.underleaf --json"],
    guide: "import",
  },
  "import read": {
    summary: "Page through an import review's items and diagnostics.",
    examples: ["underleaf import read --review-id <review-id> --json", "underleaf import read --review-id <review-id> --offset 20 --limit 20 --json"],
    guide: "import",
  },
  "import commit": {
    summary: "Write all (or --selected-items) of a review into a document.",
    examples: ["underleaf import commit --root ./project --review-id <review-id> --source-digest <sourceDigest> --create-path ./project/paper.underleaf --json"],
    guide: "import",
  },
  export: {
    summary: "Export a document to PDF, PNG, HTML, Markdown, DOCX or LaTeX (same as render).",
    examples: [`underleaf export ${T} --format docx --out report.docx`],
    guide: "render",
  },
  render: {
    summary: "Render a document to PDF (or another format). --watch re-renders on every change.",
    description: "With --out or --wait it waits and writes the file; otherwise it prints a job ID straight away. --watch keeps <name>.pdf beside a local file up to date until you press Ctrl+C.",
    examples: [
      `underleaf render ${T} --out report.pdf`,
      `underleaf render ${T} --format docx --out report.docx`,
      `underleaf render ${T} --format latex --out paper-latex.zip`,
      `underleaf render ${T} --format html --out report.html --overwrite`,
      `underleaf render ${T} --watch`,
    ],
    guide: "render",
  },
  preview: {
    summary: "Render page PNGs, or with --watch serve a read-only live preview in the browser.",
    description: "--watch serves the rendered pages on localhost (port 4729 by default) and refreshes them every time the file changes. It is read-only: to edit alongside an agent, use 'underleaf open' instead. Agents using the Underleaf MCP server don't need either: every write returns an editorUrl.",
    examples: [
      `underleaf preview ${T} --watch`,
      `underleaf preview ${T} --watch --port 5000 --no-launch`,
      `underleaf preview ${T} --pages 1,2 --ppi 200 --out page.png`,
    ],
    guide: "open",
  },
  telemetry: {
    summary: "Show whether anonymous usage analytics are on.",
    description: "Underleaf counts which features are used, under a random install id, to decide what to improve. It never sends document content, titles, file names or paths. DO_NOT_TRACK=1 or UNDERLEAF_TELEMETRY=0 turns it off for one run; CI turns it off automatically.",
    examples: ["underleaf telemetry", "underleaf telemetry --json"],
  },
  "telemetry on": {
    summary: "Turn anonymous usage analytics on.",
    examples: ["underleaf telemetry on"],
  },
  "telemetry off": {
    summary: "Turn anonymous usage analytics off.",
    examples: ["underleaf telemetry off"],
  },
  open: {
    summary: "Open Underleaf: your documents, or one document, in the editor served from this computer.",
    description: "Without --target it opens the home screen: the documents in this folder (or --root), where you can create, open and trash them. Running plain `underleaf` in a terminal does the same. Serves the full editor from 127.0.0.1 and writes every change back to the file until you press Ctrl+C. Changes the CLI or an agent makes to the file while it runs show up within a second, and the side panel's Agent tab can ask Claude Code or Codex, if installed, to work on the file. It runs in the foreground; an agent connected through the Underleaf MCP server should not start it, because the MCP server already hosts this editor and returns its URL (editorUrl) from every write.",
    examples: ["underleaf open", `underleaf open ${T}`, `underleaf open ${T} --no-launch`],
    guide: "open",
  },
  "jobs status": {
    summary: "Show a render or import job's status and its artifacts.",
    examples: ["underleaf jobs status --job-id <job-id> --json"],
    guide: "render",
  },
  "jobs cancel": {
    summary: "Cancel a running job.",
    examples: ["underleaf jobs cancel --job-id <job-id>"],
    guide: "render",
  },
  "jobs artifact": {
    summary: "Save a finished job's output file.",
    examples: ["underleaf jobs artifact --artifact-id <artifact-id> --out report.pdf"],
    guide: "render",
  },
  "history list": {
    summary: "List a document's versions, newest first. Every save is a version.",
    examples: [`underleaf history list ${T}`, `underleaf history list ${T} --limit 50 --json`],
    guide: "history",
  },
  "history get": {
    summary: "Read the document as it was at one version.",
    examples: [`underleaf history get ${T} --snapshot-id v4 --json`],
    guide: "history",
  },
  "history snapshot": {
    summary: "Save a named checkpoint you can find again easily.",
    examples: [`underleaf history snapshot ${T} --reason "Before rewrite" --file-digest <fileDigest>`],
    guide: "history",
  },
  "history diff": {
    summary: "Compare two versions (or a version with the current document).",
    examples: [`underleaf history diff ${T} --from-snapshot v3 --to-snapshot v5`],
    guide: "history",
  },
  "history restore": {
    summary: "Roll back to an earlier version. The restore is a new version, so it can be undone.",
    examples: [`underleaf history restore ${T} --version 4 --file-digest <fileDigest>`, `underleaf history restore ${T} --snapshot-id <snapshot-id> --file-digest <fileDigest>`],
    guide: "history",
  },


}

/** Groups for 'underleaf --help'. Every command appears in exactly one. */
export const COMMAND_GROUPS: readonly { title: string; commands: readonly string[] }[] = [
  { title: "Start here", commands: ["guide", "setup", "open", "preview", "render", "update", "version", "doctor", "telemetry", "telemetry on", "telemetry off"] },
  { title: "Write and edit", commands: ["documents create", "document read", "document write", "document apply", "check", "bibliography import", "operation receipt"] },
  { title: "Manage documents", commands: ["documents list", "documents get", "documents rename", "documents duplicate", "documents star", "documents trash", "documents restore", "documents delete", "assets list", "assets read", "assets add", "assets replace", "assets remove"] },
  { title: "Look and layout", commands: ["styles list", "styles apply", "presets list", "presets apply", "publishing get", "publishing set", "variables get", "variables set", "templates list", "templates get", "templates save", "templates apply", "templates delete"] },
  { title: "Output and jobs", commands: ["export", "jobs status", "jobs cancel", "jobs artifact"] },
  { title: "History and rollback", commands: ["history list", "history get", "history diff", "history snapshot", "history restore", "document diff", "document undo"] },
  { title: "Import", commands: ["import start", "import preview", "import read", "import commit"] },
  { title: "Agents", commands: ["connect claude", "connect codex", "mcp serve"] },
  { title: "Reference", commands: ["capabilities", "schemas get", "fonts list", "formats list"] },
]

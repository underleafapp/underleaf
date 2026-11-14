import { CliInputError } from "./arguments"
import { QUICKSTART_TOPIC, REFERENCE_TOPICS, type GuideTopic } from "./guide-reference"

/**
 * The manual a person reads in the terminal: `underleaf guide [topic]`.
 * Command flags and examples for agents stay in help.ts (`--help --json`);
 * this is the narrative how-to, kept in step with the website's Help Center.
 */
export type { GuideTopic }

const HOW_TO_TOPICS: readonly GuideTopic[] = [
  {
    id: "install",
    title: "Install, set up and remove",
    summary: "Install the CLI, connect agents, update and uninstall",
    body: `
Install on macOS or Linux:
  curl -fsSL https://underleaf.xyz/install.sh | sh
On Windows (PowerShell):
  powershell -c "irm https://underleaf.xyz/install.ps1 | iex"
With npm (Node 18 or later):
  npm install -g underleaf && underleaf setup

The install script downloads the package for your platform from npm, checks
its checksum, installs it to ~/.underleaf/bin (Windows: %USERPROFILE%\\.underleaf\\bin),
adds that folder to PATH and runs 'underleaf setup'. Open a new terminal
afterwards. These variables change what it does:
  UNDERLEAF_VERSION=1.2.3       install a specific version
  UNDERLEAF_INSTALL_DIR=<dir>   install somewhere else
  UNDERLEAF_NO_MODIFY_PATH=1    leave PATH alone
  UNDERLEAF_NO_SETUP=1          do not connect agents

Everything is in one program: the editor, fonts, OCR data and the MCP
server. No account is needed for local files.

Keep it up to date:
  underleaf update              install the latest version, refresh skills
  underleaf update --check      only report whether one exists
  underleaf version             version, install method and platform
  underleaf doctor              what this install can do, signed-in accounts
Interactive commands mention a new version at most once a day.
UNDERLEAF_NO_UPDATE_CHECK=1 turns that off.

Uninstall:
  underleaf connect claude --remove
  underleaf connect codex --remove
  rm -rf ~/.underleaf           (or: npm uninstall -g underleaf)
Your documents are never touched. To stop cloud access too, revoke the
connection in Settings > Agent connections on underleaf.xyz.`,
  },
  {
    id: "agents",
    title: "Connect your agent",
    summary: "Claude Code, Codex and other MCP clients",
    body: `
  underleaf setup

finds Claude Code and Codex on your PATH, registers the Underleaf MCP server
with each for every folder (rooted at your home directory) and installs the
Underleaf skill. Restart the agent afterwards. Run it again after installing
another agent. To do one agent at a time:

  underleaf connect claude --root ~/Documents
  underleaf connect codex --root ~/Documents
  underleaf connect claude --check       is it registered, and where?
  underleaf connect claude --no-skill    register without the skill
  underleaf connect claude --remove      undo it
  underleaf setup --tools core          a smaller tool set (documents, edits,
                                         reads, render, history) for cheaper turns

Any other MCP client can start the server over stdio:

  underleaf mcp serve --root ~/Documents

The server only reads and writes local files inside --root. Your agent client
decides when to ask you before a write; read-only tools are marked so clients
never prompt for reads.

Then just ask your agent: "Write a two-page report in ~/Documents/report.underleaf
with a bar chart of these numbers." Open the file with 'underleaf open' to
watch the edits arrive.

Agents write structure, not styling. Colors, fonts, font sizes and line
spacing an agent puts on text or blocks are dropped from its writes (a
warning says so), as are hex chart colors and blank-paragraph spacers. The
look comes from the document theme, which you and the agent set in publishing
settings. Writes also warn the agent about skipped heading levels, walls of
text, literal HTML and overloaded charts, and 'underleaf check' lists every
design-* warning in a document. Styling you add yourself in the editor is kept.`,
  },
  {
    id: "open",
    title: "Open, watch and preview",
    summary: "The local editor, live PDF and page previews",
    body: `
  underleaf open --root ./project --target "file:report.underleaf"

serves the full Underleaf editor from your computer (127.0.0.1, no account,
no network) and opens it in your browser. Every edit is written to the file
as you type, and changes made to the file from outside, by your agent or
another command, appear in the editor live. Images you add go to a
report.assets folder beside the file. Press Ctrl+C to stop.

  --no-launch    print the address without opening a browser
  underleaf open --target cloud:default/<document-id>
                 print a cloud document's underleaf.xyz link

Using an agent through the Underleaf MCP server? You don't need to run
this: the MCP server hosts the same editor, and every write returns its
address as editorUrl (usually http://127.0.0.1:4729/live/...). Open it once
and keep it open; the agent's changes appear as it makes them.

Keep a PDF up to date while you or an agent edits:
  underleaf render --target "file:report.underleaf" --watch
                 rewrites report.pdf beside the file on every change
  underleaf preview --target "file:report.underleaf" --watch
                 serves read-only live page previews on http://localhost:4729
                 (--port to change it)`,
  },
  {
    id: "targets",
    title: "Targets, roots and safe writes",
    summary: "file: and cloud: targets, --root, digests and operation IDs",
    body: `
Every document command names its document with --target:
  file:<path>               a local .underleaf file
  cloud:<profile>/<id>      a cloud document (profile is usually 'default')

--root is the folder local paths resolve from; files outside it are refused.
It defaults to the current directory.

Writes are checked against what you last read, so nobody's work is
overwritten by accident:
  local files      --file-digest <fileDigest from the last read>
  cloud documents  --expect-revision <revision> --expect-version <serverVersion>
A stale value returns a conflict (exit code 4). Read again and retry.

--operation-id <id> names a write. Retrying with the same ID after a network
failure never applies it twice. Use a new ID for every new change. If a write
ends with an unknown outcome (exit code 5), check it first:
  underleaf operation receipt --target <target> --operation-id <id>

--json prints one machine-readable result on stdout. Progress and warnings go
to stderr.`,
  },
  {
    id: "editing",
    title: "Create, read and edit",
    summary: "documents create, document read/write/apply, check",
    body: `
Create a blank document (the command prints the new file's target):
  underleaf documents create --root ./project --title "Report"

Read it as Underleaf Markdown, with a {#id} after every block:
  underleaf document read --target "file:report.underleaf" --format compact
Long documents are paged: --offset and --limit count blocks.

Write Markdown (see 'underleaf guide markdown'):
  underleaf document write --target "file:report.underleaf" --markdown part.md \\
    --file-digest <digest> --operation-id <id>
  --after <id> / --before <id>   where to insert (default: the end)
  --replace <id>,<id>            replace a run of top-level blocks

Apply native operations from a JSON file:
  underleaf document apply --target "file:report.underleaf" --operations ops.json \\
    --file-digest <digest> --operation-id <id>
  underleaf capabilities                 every operation and its schema
  underleaf schemas get --node-type barchart   one block's properties

Check for problems without writing or rendering:
  underleaf check --target "file:report.underleaf"
It reports broken references and citations, invalid blocks and equations that
cannot be typeset.

Check against a format spec (a journal, a thesis office, a call for papers):
  underleaf check --target "file:report.underleaf" --against generic-article
  underleaf check --target "file:report.underleaf" --against my-spec.json --json
It lists every rule the document breaks as a format-* diagnostic (the rule, the
expected and the actual value, and the block where one applies). Fix them and
run it again until it exits 0. It renders once to measure page count and layout
overflow; --no-render skips that, and those rules come back as skipped
(format-rule-skipped), not as passing. Built-in specs are generic starting
points: generic-article, generic-conference-two-column, generic-thesis. A spec
file is JSON; every rule is optional:
  {"id":"my-venue","name":"My venue",
   "page":{"sizes":["a4"],"margin":{"minMm":25},"columns":2},
   "type":{"fonts":["lora"],"fontSizePt":{"min":10,"max":11},"lineHeight":{"min":1.2}},
   "length":{"maxPages":8,"maxAbstractWords":200,"maxWords":6000},
   "structure":{"frontMatter":["title","authors","abstract"],"headings":["Introduction"],
                "bibliography":true,"citationStyle":"ieee"},
   "integrity":{"noUnresolvedReferences":true,"noLayoutOverflow":true,"captions":true}}
Only write rules you can cite from the venue's own instructions.

Manage documents:
  underleaf documents list --root ./project     (or --profile default)
  underleaf documents rename    --target <t> --title "New" <revision flags>
  underleaf documents duplicate --target <t> <revision flags>
  underleaf documents star      --target <t> --starred true <revision flags>
  underleaf documents trash / restore --target <t> <revision flags>
  underleaf documents delete    --target <t> --force <revision flags>`,
  },
  {
    id: "markdown",
    title: "Underleaf Markdown",
    summary: "The Markdown dialect for reading and writing documents",
    body: `
Plain GitHub Markdown works: headings, **bold**, *italic*, ~~strike~~,
\`code\`, links, bulleted, numbered and task lists, quotes, tables, code
fences, --- and footnotes [^1]. On top of that:

  $x^2$                       inline equation
  $$ ... $$ {#eq-main}        display equation with an ID
  ![Caption](figure.png)      figure
  Table: Results {#tab-res}   table caption, on the line before a table
  ## Methods {#sec-methods}   any block can carry {#id}
  [@knuth84]                  citation; [@a; @b], [@key, p. 4]
  @sec-methods                cross-reference to a block ID
  \`\`\`bibtex                    BibTeX entries for the bibliography
  ::: {.theorem #thm-1 title="Main result"}   theorem, lemma, proof, ...
  ...
  :::

A YAML block at the top (--- title: ... ---) sets the title, authors and
abstract. Charts, drawings and diagrams have their own fences:

  \`\`\`chart {#fig-sales}
  {"chartType":"bar","labels":["Q1","Q2"],"datasets":[{"label":"Sales","data":[3,5]}],
   "caption":"Sales"}
  \`\`\`
  \`\`\`drawing {#fig-plan}
  {"shapes":[{"kind":"rect","at":[10,10],"size":[120,60]}],"strokes":[],"caption":"Plan"}
  \`\`\`
  \`\`\`mermaid {#fig-flow} caption="Flow"
  graph TD
    A --> B
  \`\`\`

Chart types: bar, horizontalBar, stackedBar, stackedHorizontalBar, line, area,
scatter, pie, donut. Everything else (callouts, columns, toggles, table of
contents, page breaks, styled text) is one JSON node in an \`\`\`underleaf
fence, written exactly as a read prints it.

Use 'underleaf schemas get --node-type <type>' for a block's fields. Reads
with --format compact print documents in exactly this form, so the easiest way
to learn it is to read a document you made in the editor.`,
  },
  {
    id: "layout",
    title: "Page setup, variables and templates",
    summary: "Presets, publishing settings, fonts and templates",
    body: `
  underleaf presets list
  underleaf presets apply --target <t> --preset conference <revision flags>
Presets: compact, normal, wide, article, conference (two columns), thesis.

  underleaf publishing get --target <t>
  underleaf publishing set --target <t> --publishing settings.json <revision flags>
Publishing settings cover paper size, margins, columns, fonts, page numbers,
cover page, front matter and heading numbering ("headingNumbering": "none"
turns numbers off). 'publishing set' replaces all settings; to change a few,
send an updatePublishing operation with 'document apply'.

  underleaf variables get --target <t>
  underleaf variables set --target <t> --variables vars.json <revision flags>
  underleaf fonts list

Templates:
  underleaf templates list [--profile local]
  underleaf templates get --template-id <id>
  underleaf templates save --definition template.json --profile local
  underleaf templates apply --target <t> --template-id <id> <revision flags>
Local templates use the profile 'local'. Publishing to the marketplace and
upvoting need an account (templates publish / templates upvote).`,
  },
  {
    id: "assets",
    title: "Images and bibliography",
    summary: "Add images, read them back, import BibTeX",
    body: `
  underleaf assets add --target <t> --source figure.png --node-id <image-block-id> <revision flags>
  underleaf assets replace --target <t> --source new.png --asset-id <id> <revision flags>
  underleaf assets remove --target <t> --asset-id <id> <revision flags>
  underleaf assets list --target <t>
  underleaf assets read --target <t> --asset-id <id> --out figure.png

Local images are stored in <name>.assets beside the file.

  underleaf bibliography import --target <t> --bibtex refs.bib <revision flags>
adds the entries to the document's bibliography (created in IEEE style if
there is none). Existing keys are kept; --on-conflict replace overwrites them.
--bibliography-id picks one bibliography when a document has several.`,
  },
  {
    id: "render",
    title: "Render and export",
    summary: "PDF, PNG, DOCX, HTML, Markdown and LaTeX source",
    body: `
  underleaf render --target <t> --format pdf --out report.pdf
  underleaf preview --target <t> --pages 1,2 --ppi 144 --out page.png
  underleaf export --target <t> --format docx --out report.docx
  underleaf render --target <t> --format latex --out paper-latex.zip

  underleaf export --target <t> --format web --out report.html     # responsive page, themed, with outline
  underleaf export --target <t> --format slides --out deck.html    # 16:9 deck, new slide at each h1/h2 or divider
  underleaf export --target <t> --format email --out mail.html     # inline-styled, 600px, charts/math as images
Formats: pdf, png, html, markdown, docx, latex, web, slides, email ('underleaf formats list').
Local files export every format offline with no limits. DOCX exports of cloud
documents count toward your plan's weekly DOCX quota. --overwrite replaces an
existing output file.

LaTeX source (for journals that ask for it): --format latex writes one .zip with
main.tex, references.bib (when the document has a bibliography) and figures/
(images, plus charts, diagrams and drawings as PNG). Build with pdflatex main,
bibtex main, pdflatex main twice. BibTeX with natbib is used because journals ask
for a BibTeX .bbl; the style is a stock .bst, so swap in the venue's own. The
mapping: conference template is a two-column article, thesis is a report. Math is
the stored LaTeX (checked first; unsafe TeX is written as text). Anything with no
LaTeX form (record blocks, embedded media) is a visible '% UNDERLEAF: ... omitted'
comment plus a diagnostic naming the block. Fonts and line spacing are not exported.

Without --out or --wait a render returns a job ID right away:
  underleaf jobs status --job-id <id>
  underleaf jobs cancel --job-id <id>
  underleaf jobs artifact --artifact-id <id> --out report.pdf

PDF and PNG renders, and Mermaid diagrams, print through a Chromium-based
browser. Underleaf uses Chrome or Edge if installed, and otherwise downloads a
headless Chromium (about 200 MB) the first time it renders. The web editor's
preview prints the same HTML, so every surface makes the same PDF. Only the
bundled fonts are used ('underleaf fonts list'), so a document renders the same
everywhere.
More in 'underleaf guide environment'.`,
  },
  {
    id: "import",
    title: "Import PDF, Word, Markdown and HTML",
    summary: "Turn an existing file into an Underleaf document",
    body: `
  underleaf import start --root ./project --source paper.pdf --create-path ./project/paper.underleaf
  underleaf import read --review-id <id>
  underleaf import commit --review-id <id> --source-digest <digest> \\
    --operation-id <id> --create-path ./project/paper.underleaf

An import first makes a review you can read. Commit all of it, or only some
items with --selected-items <id>,<id>. Use --target instead of --create-path
to add the content to an existing document. Text extraction and English OCR
run on your computer. 'import preview' does the review in one step without
starting a job.

Markdown from Claude Docs or a chat tool imports with its tables, nested lists,
code, images and footnotes. Math written as $x$, $$x$$, \\(x\\) or \\[x\\]
becomes equations, and "$5 and $10" stays text. A Word file imports headings,
bold and italic, links, nested lists, tables, images, footnotes and Word
equations. The result of 'import commit' has a nextSteps list: choose a page
template with 'presets apply', then run
'underleaf check --target <t> --against generic-article' to see what is left.`,
  },
  {
    id: "history",
    title: "Version history and undo",
    summary: "List, compare, restore and snapshot versions",
    body: `
Every write to a local file is recorded in a hidden .<name>.history folder
beside it, including saves from the local editor. A change made to the file
outside Underleaf is recorded before the next write. Cloud documents keep a
version for every save by anyone, person or agent.

  underleaf history list --target <t>
  underleaf history get --target <t> --snapshot-id <id>
  underleaf history diff --target <t> --from-snapshot <a> --to-snapshot <b>
  underleaf history snapshot --target <t> --reason "Before rewrite" <revision flags>
  underleaf history restore --target <t> --snapshot-id <id> <revision flags>
  underleaf document undo --target <t> --steps 1 <revision flags>
  underleaf document diff --target <t> --from-snapshot <a>

A restore or undo is an ordinary write, so it becomes a version too and can
itself be undone.`,
  },
  {
    id: "cloud",
    title: "Cloud documents",
    summary: "Sign in, push, pull and work on underleaf.xyz documents",
    body: `
  underleaf auth login             approve the connection in your browser
  underleaf auth status
  underleaf auth logout
  underleaf profiles list / profiles use --profile <name>
  underleaf account overview       plan, usage and settings links

The credential is kept in your operating system's keychain and shared by the
CLI and MCP server. A profile is one signed-in account; 'default' is used
unless you pass --profile. If a command cannot open a browser, it prints a
login ID; finish with 'underleaf auth complete --login-id <id>'.

Local files and cloud documents are separate. Copy between them:
  underleaf push --local-target "file:report.underleaf" --profile default
  underleaf pull --cloud-target cloud:default/<id> --out report.underleaf
Images travel with the copy, and nothing stays linked afterwards.

Every document command works on cloud targets too:
  underleaf documents list --profile default
  underleaf document read --target cloud:default/<id> --format compact
Use --expect-revision and --expect-version instead of --file-digest.
Changes appear live in any open editor, and teammates you shared the document
with see them too. Sharing and permissions are managed on underleaf.xyz.`,
  },
  {
    id: "errors",
    title: "Exit codes and troubleshooting",
    summary: "What a failure means and what to do",
    body: `
  0  success
  2  invalid input or a missing --target         fix the command
  3  sign-in needed, or not allowed              underleaf auth login
  4  not found, conflict or stale revision       read again, then retry
  5  storage problem or unknown outcome          underleaf operation receipt
  6  quota exceeded or render failed             underleaf check
  7  timed out                                   retry, or raise --timeout-ms
  8  cancelled

With --json, a failure prints {"ok": false, "error": {code, message,
retryable, recoveryAction}} on stdout.

'command not found' after installing: open a new terminal, or run
~/.underleaf/bin/underleaf directly.
Your agent does not see Underleaf: underleaf connect claude --check (or codex),
then restart the agent.
macOS blocks the program: install with the script, npm or 'underleaf update'
instead of downloading the binary in a browser.
Problems or questions: open an issue on the Underleaf GitHub repository.`,
  },
]

/** Every topic, in reading order: quick start, how-to, then reference. */
export const GUIDE_TOPICS: readonly GuideTopic[] = [QUICKSTART_TOPIC, ...HOW_TO_TOPICS, ...REFERENCE_TOPICS]

export interface GuideResult {
  topic: string
  title: string
  text: string
  topics: readonly { id: string; title: string; summary: string }[]
}

function overview(): string {
  const width = Math.max(...GUIDE_TOPICS.map(topic => topic.id.length))
  return [
    "Underleaf: write documents that look finished, by hand or with your agent.",
    "",
    "Quick start",
    "  underleaf setup                                   connect Claude Code / Codex",
    "  underleaf documents create --root . --title \"Report\"",
    "  underleaf open --target \"file:<new file>.underleaf\"   edit it in your browser",
    "  underleaf render --target \"file:<new file>.underleaf\" --out report.pdf",
    "",
    "Local files need no account and never leave your computer. Sign in with",
    "'underleaf auth login' to work on underleaf.xyz documents.",
    "",
    "Topics (underleaf guide <topic>)",
    ...GUIDE_TOPICS.map(topic => `  ${topic.id.padEnd(width)}  ${topic.summary}`),
    "",
    `  ${"all".padEnd(width)}  Every topic, in order (underleaf guide all | less)`,
    "",
    "Every command also has --help with its options and examples.",
    "The same guide is in the Help Center on underleaf.xyz.",
  ].join("\n")
}

/** Resolve `underleaf guide [topic]`; no topic prints the overview and topic list. */
export function cliGuide(topic: string | undefined): GuideResult {
  const topics = GUIDE_TOPICS.map(({ id, title, summary }) => ({ id, title, summary }))
  if (!topic || topic === "overview") return { topic: "overview", title: "Underleaf guide", text: overview(), topics }
  if (topic.toLowerCase() === "all") return { topic: "all", title: "Underleaf guide", text: GUIDE_TOPICS.map(topicText).join("\n\n"), topics }
  const found = GUIDE_TOPICS.find(entry => entry.id === topic.toLowerCase())
  if (!found) throw new CliInputError(`Unknown guide topic '${topic}'. Topics: ${GUIDE_TOPICS.map(entry => entry.id).join(", ")}.`)
  return { topic: found.id, title: found.title, text: topicText(found), topics }
}

function topicText(topic: GuideTopic): string {
  return `${topic.title}\n${"=".repeat(topic.title.length)}\n${topic.body.replace(/^\n/, "").trimEnd()}`
}

/** The whole guide as Markdown: docs/underleaf-cli-guide.md (scripts/generate-cli-guide.ts). */
export function guideMarkdown(): string {
  return [
    "<!-- Generated from packages/cli/src/guide.ts and guide-reference.ts by `bun scripts/generate-cli-guide.ts`. Edit the guide there, then regenerate. -->",
    "",
    "# Underleaf CLI guide",
    "",
    "The manual for using the Underleaf CLI by hand. It is the same text as `underleaf guide all`; every command also has `underleaf <command> --help` with its options and examples.",
    "",
    "## Contents",
    "",
    ...GUIDE_TOPICS.map((topic) => `- [${topic.title}](#${topic.id}): ${topic.summary}`),
    "",
    ...GUIDE_TOPICS.flatMap((topic) => [
      `<a id="${topic.id}"></a>`,
      "",
      `## ${topic.title}`,
      "",
      `${topic.summary.replace(/\.?$/, ".")} In the terminal: \`underleaf guide ${topic.id}\`.`,
      "",
      "````text",
      topic.body.replace(/^\n/, "").trimEnd(),
      "````",
      "",
    ]),
  ].join("\n")
}

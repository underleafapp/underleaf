<!-- Generated from packages/cli/src/guide.ts and guide-reference.ts by `bun scripts/generate-cli-guide.ts`. Edit the guide there, then regenerate. -->

# Underleaf CLI guide

The manual for using the Underleaf CLI by hand. It is the same text as `underleaf guide all`; every command also has `underleaf <command> --help` with its options and examples.

## Contents

- [Quick start](#quickstart): Make, edit, preview and render your first document in five minutes
- [Install, set up and remove](#install): Install the CLI, connect agents, update and uninstall
- [Connect your agent](#agents): Claude Code, Codex and other MCP clients
- [Open, watch and preview](#open): The local editor, live PDF and page previews
- [Targets, roots and safe writes](#targets): file: and cloud: targets, --root, digests and operation IDs
- [Create, read and edit](#editing): documents create, document read/write/apply, check
- [Underleaf Markdown](#markdown): The Markdown dialect for reading and writing documents
- [Page setup, variables and templates](#layout): Presets, publishing settings, fonts and templates
- [Images and bibliography](#assets): Add images, read them back, import BibTeX
- [Render and export](#render): PDF, PNG, DOCX, HTML, Markdown and LaTeX source
- [Import PDF, Word, Markdown and HTML](#import): Turn an existing file into an Underleaf document
- [Version history and undo](#history): List, compare, restore and snapshot versions
- [Cloud documents](#cloud): Sign in, push, pull and work on underleaf.xyz documents
- [Exit codes and troubleshooting](#errors): What a failure means and what to do
- [The MCP server](#mcp): mcp serve, --root, --tools core, the tool list, resources, and the live preview URL
- [Environment variables and files](#environment): Every UNDERLEAF_* variable, and where Underleaf keeps profiles, caches and history
- [Reference: discovery commands and JSON output](#reference): capabilities, schemas, fonts and formats; targets; scripting with --json

<a id="quickstart"></a>

## Quick start

Make, edit, preview and render your first document in five minutes. In the terminal: `underleaf guide quickstart`.

````text
Underleaf documents are .underleaf files: structured documents (headings, math, tables,
charts, diagrams, citations) that render to a typeset PDF. You can write them yourself,
or let a coding agent write them for you.

1. Install and connect your agents (see 'underleaf guide install'):

     curl -fsSL https://underleaf.xyz/install.sh | sh

2. Make a folder for your documents and create one:

     mkdir -p ~/Documents/papers && cd ~/Documents/papers
     underleaf documents create --title "My report"

   It prints the new file's target, e.g. file:/Users/you/Documents/papers/my-report-1a2b.underleaf.
   Every other command takes that target with --target.

3. Write in the editor. This opens the full Underleaf editor in your browser, served from
   your own computer (no account, works offline). Every change is saved to the file:

     underleaf open --target file:my-report-1a2b.underleaf

   Press Ctrl+C in the terminal when you are done.

4. Or write in Markdown from the terminal:

     cat > intro.md <<'EOF'
     # Introduction {#sec-intro}

     Energy is $E = mc^2$, as shown in @fig-results.
     EOF
     underleaf document read --target file:my-report-1a2b.underleaf --format compact
     underleaf document write --target file:my-report-1a2b.underleaf --markdown intro.md \
       --file-digest <fileDigest printed by the read>

5. Watch it render live while you (or an agent) edit:

     underleaf preview --target file:my-report-1a2b.underleaf --watch

6. Make the PDF (or DOCX, HTML, Markdown, PNG):

     underleaf render --target file:my-report-1a2b.underleaf --out report.pdf

To have an agent do the writing, run 'underleaf setup', start Claude Code or Codex in the
folder and ask it to write the document. See 'underleaf guide agents'.

Every command has its own help with examples: 'underleaf render --help'.
````

<a id="install"></a>

## Install, set up and remove

Install the CLI, connect agents, update and uninstall. In the terminal: `underleaf guide install`.

````text
Install on macOS or Linux:
  curl -fsSL https://underleaf.xyz/install.sh | sh
On Windows (PowerShell):
  powershell -c "irm https://underleaf.xyz/install.ps1 | iex"
With npm (Node 18 or later):
  npm install -g underleaf && underleaf setup

The install script downloads the package for your platform from npm, checks
its checksum, installs it to ~/.underleaf/bin (Windows: %USERPROFILE%\.underleaf\bin),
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
connection in Settings > Agent connections on underleaf.xyz.
````

<a id="agents"></a>

## Connect your agent

Claude Code, Codex and other MCP clients. In the terminal: `underleaf guide agents`.

````text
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
design-* warning in a document. Styling you add yourself in the editor is kept.
````

<a id="open"></a>

## Open, watch and preview

The local editor, live PDF and page previews. In the terminal: `underleaf guide open`.

````text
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
                 (--port to change it)
````

<a id="targets"></a>

## Targets, roots and safe writes

file: and cloud: targets, --root, digests and operation IDs. In the terminal: `underleaf guide targets`.

````text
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
to stderr.
````

<a id="editing"></a>

## Create, read and edit

documents create, document read/write/apply, check. In the terminal: `underleaf guide editing`.

````text
Create a blank document (the command prints the new file's target):
  underleaf documents create --root ./project --title "Report"

Read it as Underleaf Markdown, with a {#id} after every block:
  underleaf document read --target "file:report.underleaf" --format compact
Long documents are paged: --offset and --limit count blocks.

Write Markdown (see 'underleaf guide markdown'):
  underleaf document write --target "file:report.underleaf" --markdown part.md \
    --file-digest <digest> --operation-id <id>
  --after <id> / --before <id>   where to insert (default: the end)
  --replace <id>,<id>            replace a run of top-level blocks

Apply native operations from a JSON file:
  underleaf document apply --target "file:report.underleaf" --operations ops.json \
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
  underleaf documents delete    --target <t> --force <revision flags>
````

<a id="markdown"></a>

## Underleaf Markdown

The Markdown dialect for reading and writing documents. In the terminal: `underleaf guide markdown`.

````text
Plain GitHub Markdown works: headings, **bold**, *italic*, ~~strike~~,
`code`, links, bulleted, numbered and task lists, quotes, tables, code
fences, --- and footnotes [^1]. On top of that:

  $x^2$                       inline equation
  $$ ... $$ {#eq-main}        display equation with an ID
  ![Caption](figure.png)      figure
  Table: Results {#tab-res}   table caption, on the line before a table
  ## Methods {#sec-methods}   any block can carry {#id}
  [@knuth84]                  citation; [@a; @b], [@key, p. 4]
  @sec-methods                cross-reference to a block ID
  ```bibtex                    BibTeX entries for the bibliography
  ::: {.theorem #thm-1 title="Main result"}   theorem, lemma, proof, ...
  ...
  :::

A YAML block at the top (--- title: ... ---) sets the title, authors and
abstract. Charts, drawings and diagrams have their own fences:

  ```chart {#fig-sales}
  {"chartType":"bar","labels":["Q1","Q2"],"datasets":[{"label":"Sales","data":[3,5]}],
   "caption":"Sales"}
  ```
  ```drawing {#fig-plan}
  {"shapes":[{"kind":"rect","at":[10,10],"size":[120,60]}],"strokes":[],"caption":"Plan"}
  ```
  ```mermaid {#fig-flow} caption="Flow"
  graph TD
    A --> B
  ```

Chart types: bar, horizontalBar, stackedBar, stackedHorizontalBar, line, area,
scatter, pie, donut. Everything else (callouts, columns, toggles, table of
contents, page breaks, styled text) is one JSON node in an ```underleaf
fence, written exactly as a read prints it.

Use 'underleaf schemas get --node-type <type>' for a block's fields. Reads
with --format compact print documents in exactly this form, so the easiest way
to learn it is to read a document you made in the editor.
````

<a id="layout"></a>

## Page setup, variables and templates

Presets, publishing settings, fonts and templates. In the terminal: `underleaf guide layout`.

````text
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
upvoting need an account (templates publish / templates upvote).
````

<a id="assets"></a>

## Images and bibliography

Add images, read them back, import BibTeX. In the terminal: `underleaf guide assets`.

````text
  underleaf assets add --target <t> --source figure.png --node-id <image-block-id> <revision flags>
  underleaf assets replace --target <t> --source new.png --asset-id <id> <revision flags>
  underleaf assets remove --target <t> --asset-id <id> <revision flags>
  underleaf assets list --target <t>
  underleaf assets read --target <t> --asset-id <id> --out figure.png

Local images are stored in <name>.assets beside the file.

  underleaf bibliography import --target <t> --bibtex refs.bib <revision flags>
adds the entries to the document's bibliography (created in IEEE style if
there is none). Existing keys are kept; --on-conflict replace overwrites them.
--bibliography-id picks one bibliography when a document has several.
````

<a id="render"></a>

## Render and export

PDF, PNG, DOCX, HTML, Markdown and LaTeX source. In the terminal: `underleaf guide render`.

````text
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
More in 'underleaf guide environment'.
````

<a id="import"></a>

## Import PDF, Word, Markdown and HTML

Turn an existing file into an Underleaf document. In the terminal: `underleaf guide import`.

````text
  underleaf import start --root ./project --source paper.pdf --create-path ./project/paper.underleaf
  underleaf import read --review-id <id>
  underleaf import commit --review-id <id> --source-digest <digest> \
    --operation-id <id> --create-path ./project/paper.underleaf

An import first makes a review you can read. Commit all of it, or only some
items with --selected-items <id>,<id>. Use --target instead of --create-path
to add the content to an existing document. Text extraction and English OCR
run on your computer. 'import preview' does the review in one step without
starting a job.

Markdown from Claude Docs or a chat tool imports with its tables, nested lists,
code, images and footnotes. Math written as $x$, $$x$$, \(x\) or \[x\]
becomes equations, and "$5 and $10" stays text. A Word file imports headings,
bold and italic, links, nested lists, tables, images, footnotes and Word
equations. The result of 'import commit' has a nextSteps list: choose a page
template with 'presets apply', then run
'underleaf check --target <t> --against generic-article' to see what is left.
````

<a id="history"></a>

## Version history and undo

List, compare, restore and snapshot versions. In the terminal: `underleaf guide history`.

````text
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
itself be undone.
````

<a id="cloud"></a>

## Cloud documents

Sign in, push, pull and work on underleaf.xyz documents. In the terminal: `underleaf guide cloud`.

````text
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
with see them too. Sharing and permissions are managed on underleaf.xyz.
````

<a id="errors"></a>

## Exit codes and troubleshooting

What a failure means and what to do. In the terminal: `underleaf guide errors`.

````text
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
Problems or questions: open an issue on the Underleaf GitHub repository.
````

<a id="mcp"></a>

## The MCP server

mcp serve, --root, --tools core, the tool list, resources, and the live preview URL. In the terminal: `underleaf guide mcp`.

````text
  underleaf mcp serve --root /path/to/documents
  underleaf mcp serve --root /path/to/documents --tools core

The server speaks MCP over stdio; stdout carries protocol messages only, logs go to stderr.
'setup' and 'connect' register it for you, so you rarely run it by hand.

  --root <folder>        The only folder whose files the agent may read or write.
  --tools all|core       all (default) registers every tool. core registers only
                         underleaf_document, underleaf_apply, underleaf_read, underleaf_render,
                         underleaf_history and underleaf_describe: about half the tool-definition
                         text the agent reads on every turn, which makes each turn cheaper.
                         Import, templates, assets, cloud copies, jobs and sign-in then stay
                         available through the CLI.
  --state-directory <d>  Where jobs and receipts are kept (default: the Underleaf cache).

TOOLS

Each tool takes an 'action'. underleaf_read holds every read-only action (documents,
history, templates, jobs, fonts, schemas, account); the others write:
  underleaf_document   create, rename, duplicate, star, trash, restore, delete, open, close_session
  underleaf_apply      operations, set_publishing, set_variables, apply_preset
  underleaf_render     start a render or export
  underleaf_history    snapshot, restore, undo
  underleaf_describe   capabilities, operation and node schemas, fonts, formats, presets
  underleaf_asset, underleaf_template, underleaf_import, underleaf_copy, underleaf_job,
  underleaf_artifact, underleaf_auth, underleaf_account   (not in core)

RESOURCES

  underleaf://guide/operations   Targets, revisions and the operation catalog.
  underleaf://guide/academic     Papers: front matter, theorems, citations, references.
  underleaf://guide/visuals      Charts, drawings, Mermaid and figure sizing.

LIVE EDITOR AND AUTOMATIC PDF

Every successful write to a local file checks the document and renders <name>.pdf beside
it. The write result carries the PDF path, any diagnostics and editorUrl
(http://127.0.0.1:4729/live/...): the full editor, hosted by the MCP server, where the
person can read and edit the file while the agent works. Each write shows there before
the result returns, and the URL stays the same for the whole session. underleaf_document
'open' returns the same URL without writing. The read-only page preview is at /preview/
on the same port.
````

<a id="environment"></a>

## Environment variables and files

Every UNDERLEAF_* variable, and where Underleaf keeps profiles, caches and history. In the terminal: `underleaf guide environment`.

````text
RUNNING

  UNDERLEAF_CACHE_DIR=<dir>           Cache folder: extracted fonts, Mermaid cache
                                      and browser, update-check state, jobs.
  UNDERLEAF_CONFIG_DIR=<dir>          Profile settings (default ~/.config/underleaf).
                                      Credentials are in the OS credential store, not here.
  UNDERLEAF_NO_UPDATE_CHECK=1         Never check for new versions (also off when CI is set).
  CODEX_HOME=<dir>                    Where Codex, and so the Codex skill, lives (default ~/.codex).

CONNECTING AGENTS

  UNDERLEAF_EXECUTABLE=<path>         The executable 'connect'/'setup' register (default: this one).
  UNDERLEAF_MCP_COMMAND, UNDERLEAF_MCP_ENTRY
                                      Register "<command> <entry> mcp serve" instead, e.g. a
                                      development checkout run with bun.

INSTALLING (install.sh / install.ps1)

  UNDERLEAF_VERSION, UNDERLEAF_INSTALL_DIR, UNDERLEAF_NO_MODIFY_PATH=1, UNDERLEAF_NO_SETUP=1,
  UNDERLEAF_NPM_REGISTRY. See 'underleaf guide install'.

DEFAULT LOCATIONS

  Executable    ~/.underleaf/bin/underleaf (script installs)
  Profiles      ~/.config/underleaf
  Credentials   macOS Keychain / Windows Credential Manager / Linux Secret Service
  Cache         macOS ~/Library/Caches/underleaf
                Linux $XDG_CACHE_HOME/underleaf (default ~/.cache/underleaf)
                Windows %LOCALAPPDATA%\underleaf\Cache
  History       .<name>.underleaf.history/ beside each document
  Images        <name>.assets/ beside each document
````

<a id="reference"></a>

## Reference: discovery commands and JSON output

capabilities, schemas, fonts and formats; targets; scripting with --json. In the terminal: `underleaf guide reference`.

````text
DISCOVERY

  underleaf capabilities --json               Everything this runtime supports, with the
                                              operation catalog and limits.
  underleaf schemas get --node-type table     Exact properties of one block type.
  underleaf fonts list                        Bundled fonts (use their IDs in publishing).
  underleaf formats list                      Render formats and their options.
  underleaf presets list                      Publishing presets.

TARGETS

  file:<path>                 A local file; relative paths resolve from --root.
  cloud:<profile>/<id>        A cloud document. cloud:<id> works with --profile.

HELP

  underleaf --help                    Every command, grouped.
  underleaf <group> --help            Every command in a group, e.g. the history group.
  underleaf <command> --help          Options, examples and notes.
  underleaf <command> --help --json   The same, for scripts and agents.
  underleaf guide [topic]             This guide. 'underleaf guide all' prints it all.

SCRIPTING

Add --json to any command for one JSON value on stdout. Options take --name value or
--name=value; boolean options also accept --name=true|false. '--' ends the options.
Without --json, results are printed as indented JSON (compact reads print Markdown).
````

export interface GuideTopic {
  /** What you type after 'underleaf guide'. */
  id: string
  title: string
  /** One line, shown in the topic list. */
  summary: string
  /** Plain text for the terminal (also published as docs/underleaf-cli-guide.md). */
  body: string
}

/** The quick start, shown first in 'underleaf guide'. */
export const QUICKSTART_TOPIC: GuideTopic = {
    id: "quickstart",
    title: "Quick start",
    summary: "Make, edit, preview and render your first document in five minutes",
    body: `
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
     underleaf document write --target file:my-report-1a2b.underleaf --markdown intro.md \\
       --file-digest <fileDigest printed by the read>

5. Watch it render live while you (or an agent) edit:

     underleaf preview --target file:my-report-1a2b.underleaf --watch

6. Make the PDF (or DOCX, HTML, Markdown, Typst, PNG):

     underleaf render --target file:my-report-1a2b.underleaf --out report.pdf

To have an agent do the writing, run 'underleaf setup', start Claude Code or Codex in the
folder and ask it to write the document. See 'underleaf guide agents'.

Every command has its own help with examples: 'underleaf render --help'.
`,
  }

/** Reference topics shown after the how-to topics. */
export const REFERENCE_TOPICS: readonly GuideTopic[] = [
  {
    id: "mcp",
    title: "The MCP server",
    summary: "mcp serve, --root, --tools core, the tool list, resources, and the live preview URL",
    body: `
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
`,
  },
  {
    id: "environment",
    title: "Environment variables and files",
    summary: "Every UNDERLEAF_* variable, and where Underleaf keeps profiles, caches and history",
    body: `
RUNNING

  UNDERLEAF_TYPST_SERVER_DISABLED=1   Do not use the warm compile server; compile each render
                                      in its own process.
  UNDERLEAF_TYPST_SERVER_IDLE_MS=<ms> How long the warm compile server stays up when idle
                                      (default 300000, 5 minutes).
  UNDERLEAF_CACHE_DIR=<dir>           Cache folder: extracted fonts and engine, Mermaid cache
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
                Windows %LOCALAPPDATA%\\underleaf\\Cache
  History       .<name>.underleaf.history/ beside each document
  Images        <name>.assets/ beside each document
`,
  },
  {
    id: "reference",
    title: "Reference: discovery commands and JSON output",
    summary: "capabilities, schemas, fonts and formats; targets; scripting with --json",
    body: `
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
`,
  },
]

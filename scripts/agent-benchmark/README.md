# Agent benchmark: LaTeX vs Underleaf

Has an agent write the same document twice, once in LaTeX and once through the Underleaf MCP server, then apply the same six revisions. It counts turns, tool calls, errors, tokens, time and cost for each phase, and checks the PDF for the required content and for silent defects.

There are three documents, each a brief plus a revision pass in `docs/`:

- `report`: a business report (cover page, table of contents, a callout, two tables, bar, line and pie charts, a drawn flow diagram, a numbered list, cross-references). The revisions change table values and add a row, add a chart bar and a diagram box, add a list item and a cross-reference, and edit the cover subtitle and a number in the summary.
- `paper`: a short research paper covering the remaining blocks: title block with affiliations and abstract, numbered equations, a definition, lemma and proof, a code listing, a Mermaid diagram, a function plot, side-by-side columns, headline statistics, a timeline, a footnote, a block quotation and an IEEE bibliography. The revisions edit a table and a statistic, add a diagram node, a citation, an author and a corollary.
- `resume`: a one-page resume (header with contact details, summary, three roles, education, projects, skills). The revisions add a bullet and a role, change dates, add a skill and remove the GPA, and it must still fit on one page.

## Run

The agent is Codex by default (`BENCH_AGENT=codex`, its configured default model and effort; each run gets a clean `CODEX_HOME` holding only your sign-in, that model and, for Underleaf, the skill `underleaf connect codex` installs). `BENCH_AGENT=claude` drives the `claude` CLI instead. Needs the agent's CLI signed in, TeX Live (`pdflatex`, `latexmk`) and `poppler-utils` (or Python `pypdf`); the Claude LaTeX agent also needs `bubblewrap` + `socat` for its bash sandbox.

```sh
python3 scripts/agent-benchmark/run.py latex report tex-report-1 --edits
python3 scripts/agent-benchmark/run.py underleaf report ul-report-1 --edits
python3 scripts/agent-benchmark/run.py underleaf resume ul-resume-1 --edits
python3 scripts/agent-benchmark/summary.py latex=tex-report-1 underleaf=ul-report-1
python3 scripts/agent-benchmark/metrics.py ul-report-1   # one run: tool counts and every error
python3 scripts/agent-benchmark/show.py scripts/agent-benchmark/runs/ul-report-1/write.jsonl   # the transcript
```

`BENCH_MODEL` (default `claude-haiku-5-5`) and `BENCH_EFFORT` (default `low`) choose the agent;  Runs land in `scripts/agent-benchmark/runs/`, or in `BENCH_RUNS`. The Underleaf agent gets the skill that `underleaf connect claude` installs (read from `packages/cli/src/commands/skill.ts`) and the MCP server from this checkout, so a run measures the code as it is. Don't edit the code while runs are going: each phase starts its own MCP server.

Both agents run with `--permission-mode dontAsk`. The LaTeX agent's bash runs in Claude's sandbox, with writes limited to its run folder. An allowlist of commands would deny compound compile commands, which costs LaTeX turns it would not spend in real use. The Underleaf agent gets only the `underleaf_*` tools, MCP resources and Read.

`pdfOK` in the summary means the PDF exists, has no unresolved references, contains every required string for that phase (`WANT` in `metrics.py`), has no silent defects (a heading number printed twice, "Table Table 1", two QED marks) and, for the resume, is one page. Compare runs of the same document only. Codex reports no cost, so the summary shows tokens; `tool out` is the characters tool results put into the agent's context. `python3 dump.py runs/<name>/<phase>.jsonl` prints a Codex transcript.

## Replaying a run without a model

`replay.ts` sends a run's MCP calls to the server from this checkout and times each one, so a fix for an error an agent hit can be checked in seconds instead of another model run. Save the calls as `[{tool, args}]` (the `mcp_tool_call` items of a Codex transcript), then:

```sh
bun scripts/agent-benchmark/replay.ts calls.json /tmp/replay-root
```

Paths under `runs/<name>/` in the arguments are rewritten to the root you pass.

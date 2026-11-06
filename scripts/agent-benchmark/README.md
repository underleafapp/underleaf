# Agent benchmark: LaTeX vs Underleaf

Has a small model write the same paper twice, once in LaTeX and once through the Underleaf MCP server, then apply the same six revisions. It counts turns, tool calls, errors, tokens, time and cost for each phase.

- `brief.md`: the paper (front matter, 5 sections, 2 equations, a definition, lemma, theorem and proof, a table, bar, line and pie charts, an architecture diagram, 5 citations, cross-references throughout).
- `edits.md`: the revision pass (a table value and a new row, a chart bar, a diagram box, a new corollary, a new citation, a number in the abstract).

## Run

Needs the `claude` CLI signed in, TeX Live (`pdflatex`, `bibtex`, `latexmk`), `poppler-utils`, and `bubblewrap` + `socat` for the LaTeX agent's bash sandbox.

```sh
python3 scripts/agent-benchmark/run.py latex tex-1 --edits
python3 scripts/agent-benchmark/run.py underleaf ul-1 --edits
python3 scripts/agent-benchmark/summary.py latex=tex-1 underleaf=ul-1
python3 scripts/agent-benchmark/metrics.py ul-1   # one run: tool counts and every error
python3 scripts/agent-benchmark/show.py scripts/agent-benchmark/runs/ul-1/write.jsonl   # the transcript
```

`BENCH_MODEL` (default `claude-haiku-5-5`) and `BENCH_EFFORT` (default `low`) choose the agent; `BENCH_MCP_TOOLS=core` runs the MCP server with `--tools core`. Runs land in `scripts/agent-benchmark/runs/`, or in `BENCH_RUNS`. The Underleaf agent gets the skill that `underleaf connect claude` installs (read from `packages/cli/src/commands/skill.ts`) and the MCP server from this checkout, so a run measures the code as it is. Don't edit the code while runs are going: each phase starts its own MCP server.

Both agents run with `--permission-mode dontAsk`. The LaTeX agent's bash runs in Claude Code's sandbox, with writes limited to its run folder. An allowlist of commands would deny compound compile commands, which costs LaTeX turns it would not spend in real use. The Underleaf agent gets only the `underleaf_*` tools, MCP resources and Read.

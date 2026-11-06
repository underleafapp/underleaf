#!/usr/bin/env python3
"""Run one benchmark condition: python3 run.py <latex|underleaf> <run_name> [--edits]"""
import json, os, subprocess, sys, time, pathlib
BENCH = pathlib.Path(__file__).resolve().parent
TALEX = os.environ.get("TALEX", str(pathlib.Path(__file__).resolve().parents[2]))
MODEL = os.environ.get("BENCH_MODEL", "claude-haiku-5-5")
EFFORT = os.environ.get("BENCH_EFFORT", "low")
MCP_TOOLS = os.environ.get("BENCH_MCP_TOOLS", "all")  # "core" for `mcp serve --tools core`

def skill_text():
    """The skill `underleaf connect claude` installs, read from the source so runs track the code."""
    import re
    src = (pathlib.Path(TALEX) / "packages/cli/src/commands/skill.ts").read_text()
    return re.search(r"export const UNDERLEAF_SKILL = `(.*?)`\n", src, re.S).group(1).replace("\\`", "`")

def prompts(cond):
    brief = (BENCH / "brief.md").read_text()
    edits = (BENCH / "edits.md").read_text()
    if cond == "latex":
        sysp = ("You write LaTeX papers. TeX Live is installed (pdflatex, bibtex, latexmk; packages include amsmath, amsthm, "
                "graphicx, booktabs, hyperref, cleveref, tikz, pgfplots, natbib). Work in the current directory.")
        task = (f"{brief}\n\nWrite the paper as paper.tex (bibliography in refs.bib) in the current directory and compile it to paper.pdf. "
                "You are done when paper.pdf builds with no LaTeX errors and no undefined references or citations. Work efficiently.")
        etask = f"{edits}\n\nThe paper is paper.tex in the current directory. You are done when paper.pdf is rebuilt with no errors and no undefined references or citations. Work efficiently."
    else:
        sysp = skill_text()
        task = (f"{brief}\n\nWrite the paper as the local Underleaf document paper.underleaf in the current directory "
                f"(local scope rootPath: {os.getcwd()}) using the underleaf MCP tools, and render it to paper.pdf in the same directory. "
                "You are done when the document has no error diagnostics and paper.pdf is rendered. Work efficiently.")
        etask = f"{edits}\n\nThe paper is the local Underleaf document (.underleaf file) you wrote in {os.getcwd()}. You are done when the document has no error diagnostics and paper.pdf in that directory is re-rendered. Work efficiently."
    return sysp, task, etask

def claude(cond, prompt, sysp, resume=None, log=None):
    args = ["claude", "-p", prompt, "--model", MODEL, "--effort", EFFORT, "--output-format", "stream-json", "--verbose",
            "--permission-mode", "dontAsk", "--setting-sources", "local", "--strict-mcp-config", "--disable-slash-commands",
            "--append-system-prompt", sysp, "--max-turns", "80"]
    if cond == "latex":
        args += ["--tools", "Bash,Read,Write,Edit", "--allowedTools", "Read", "Write(./**)", "Edit(./**)", "--settings", json.dumps({"sandbox": {"enabled": True, "autoAllowBashIfSandboxed": True, "allowUnsandboxedCommands": False}})]
    else:
        cfg = {"mcpServers": {"underleaf": {"command": "bun", "args": [f"{TALEX}/packages/cli/src/bin.ts", "mcp", "serve", "--root", os.getcwd(), "--tools", MCP_TOOLS]}}}
        pathlib.Path(".mcp-bench.json").write_text(json.dumps(cfg))
        args += ["--tools", "Read,ListMcpResourcesTool,ReadMcpResourceTool", "--mcp-config", ".mcp-bench.json", "--allowedTools", "mcp__underleaf", "ListMcpResourcesTool", "ReadMcpResourceTool", "Read"]
    if resume: args += ["--resume", resume]
    env = dict(os.environ)
    t0 = time.time()
    with open(log, "w") as f:
        p = subprocess.run(args, stdout=f, stderr=subprocess.STDOUT, env=env, timeout=3600)
    return time.time() - t0

def main():
    cond, name = sys.argv[1], sys.argv[2]
    phases = ["write", "edit"] if "--edits" in sys.argv else ["write"]
    d = pathlib.Path(os.environ.get("BENCH_RUNS", BENCH / "runs")) / name
    d.mkdir(parents=True, exist_ok=True)
    os.chdir(d)
    sysp, task, etask = prompts(cond)
    session = None
    for ph in phases:
        log = f"{ph}.jsonl"
        wall = claude(cond, task if ph == "write" else etask, sysp, resume=session, log=log)
        for line in open(log):
            try: ev = json.loads(line)
            except Exception: continue
            if ev.get("type") == "system" and ev.get("session_id"): session = ev["session_id"]
        pathlib.Path(f"{ph}.wall").write_text(f"{wall:.1f}")
        if os.path.exists("paper.pdf"):
            subprocess.run(["cp", "paper.pdf", f"paper-{ph}.pdf"])
        print(name, ph, f"{wall:.0f}s", flush=True)

main()
